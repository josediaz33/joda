// Pares de lectura y escritura de los permisos (docs/security-spec.md §3.1, «La trampa de la
// lectura»; WP-C24). Con RLS, `INSERT ... RETURNING` y los `UPDATE`/`DELETE` que leen columnas
// evalúan también la política de LECTURA de la tabla: un rol que escribe sin poder leer no recibe un
// error que lo explique (42501 en el `create` de Prisma, cero filas en un `UPDATE ... WHERE`). La
// base no impide armar ese rol; lo impide la administración de roles, con esta tabla.
//
// Cada fila sale de una política de `packages/db` y está fijada para los roles de sistema por los
// invariantes 94 (tablas sensibles) y 129 (el ledger). Un permiso de escritura nuevo con política
// de lectura propia entra acá en el mismo PR que su política.
//
// Las dos EXCEPCIONES registradas no son pares exigidos: valen para los roles de sistema y también
// para los personalizados, porque la API hace esas escrituras sin leer, a propósito:
//   · `market.purchase_order:receive` sin `market.purchase_order:read`: el depósito carga la
//     recepción en borrador sin ver precios (WP-C15, `app.receivable_order_lines`).
//   · `sales.order:write` sin `inventory.stock:read`: el vendedor registra el movimiento `sale` y
//     el COGS sin `RETURNING` (WP-B11f, WP-B11g).
// Exigir la lectura ahí le daría a un rol personalizado de depósito o de venta los costos que esas
// excepciones existen para no mostrarle.
//
// Los permisos nuevos de WP-B11g, `sales.cogs:read` y `settings.audit:read`, son solo de lectura: no
// tienen par. Quienes escriben `sale_cogs_entries` y `audit_log` lo hacen sin `RETURNING`.

export interface PermissionReadPair {
  /** El permiso de escritura que se asigna. */
  readonly write: string;
  /** El de lectura que tiene que venir con él. */
  readonly read: string;
  /** La tabla cuya política de lectura exige `read` (solo para el mensaje y la documentación). */
  readonly table: string;
}

export const PERMISSION_READ_PAIRS: readonly PermissionReadPair[] = [
  { write: "market.supplier:write", read: "market.supplier:read", table: "suppliers" },
  {
    write: "market.purchase_order:write",
    read: "market.purchase_order:read",
    table: "purchase_orders",
  },
  {
    write: "market.purchase_order:approve",
    read: "market.purchase_order:read",
    table: "purchase_orders",
  },
  // `return_out` (WP-B11f): devolver al proveedor escribe un movimiento del ledger.
  {
    write: "market.purchase_order:write",
    read: "inventory.stock:read",
    table: "inventory_movements",
  },
  { write: "market.purchase_order:receive", read: "inventory.stock:read", table: "inventory_lots" },
  { write: "inventory.decant:execute", read: "inventory.stock:read", table: "inventory_lots" },
  { write: "sales.order:refund", read: "inventory.stock:read", table: "inventory_lots" },
  { write: "inventory.stock:adjust", read: "inventory.stock:read", table: "inventory_lots" },
  {
    write: "accounting.journal:write",
    read: "accounting.journal:read",
    table: "chart_of_accounts",
  },
  {
    write: "accounting.deposit:write",
    read: "accounting.deposit:read",
    table: "customer_deposits",
  },
  { write: "market.sourcing:write", read: "market.sourcing:read", table: "sourcing_scenarios" },
  // La caja (WP-C22, `0054_cash_sessions.sql`): las sesiones y los movimientos se leen con
  // `accounting.cashbox:read` y se escriben con `:write`.
  {
    write: "accounting.cashbox:write",
    read: "accounting.cashbox:read",
    table: "cash_sessions",
  },
  // Las cuentas de dinero (WP-T01, `0057_financial_accounts.sql`): cuentas, saldos y extractos se
  // leen con `accounting.account:read`; administrar y corregir exige además poder leer.
  {
    write: "accounting.account:write",
    read: "accounting.account:read",
    table: "financial_accounts",
  },
  // Las transferencias (WP-T03, `0059_account_transfers.sql`): dueño y encargado transfieren;
  // la política de INSERT del ledger también pide leer las cuentas.
  {
    write: "accounting.transfer:write",
    read: "accounting.account:read",
    table: "account_movements",
  },
  // Los egresos, los ingresos manuales y los pagos a proveedor (WP-T05, `0061_expenses_supplier_payments.sql`):
  // dueño y encargado los registran; las políticas del ledger y de `supplier_payments` también piden
  // leer las cuentas. El pago pide además leer la orden (`WRITE_WITHOUT_READ_EXCEPTIONS` no lo exime).
  {
    write: "accounting.entry:write",
    read: "accounting.account:read",
    table: "account_movements",
  },
  {
    write: "accounting.entry:write",
    read: "market.purchase_order:read",
    table: "supplier_payments",
  },
  // La API valida la cuenta contable elegida leyéndola bajo RLS antes de ligarla.
  {
    write: "accounting.account:write",
    read: "accounting.journal:read",
    table: "chart_of_accounts",
  },
  // `roles`, `role_permissions` y `staff_user_roles` se leen por tenant (la API resuelve permisos
  // con ellas), pero quien administra usuarios tiene que ver la pantalla que los lista.
  { write: "settings.user:write", read: "settings.user:read", table: "roles" },
];

/** Escrituras que la API hace sin leer, a propósito: no se les exige la lectura (ver arriba). */
export const WRITE_WITHOUT_READ_EXCEPTIONS: readonly PermissionReadPair[] = [
  {
    write: "market.purchase_order:receive",
    read: "market.purchase_order:read",
    table: "purchase_orders",
  },
  { write: "sales.order:write", read: "inventory.stock:read", table: "inventory_movements" },
];

export interface MissingReadPermission {
  readonly write: string;
  readonly read: string;
}

/**
 * Los pares incompletos de un conjunto de permisos: cada permiso de escritura presente cuyo permiso
 * de lectura falta. Vacío si el conjunto se puede asignar a un rol. Ordenado como la tabla.
 */
export function findMissingReadPermissions(
  permissions: Iterable<string>,
): readonly MissingReadPermission[] {
  const granted = new Set(permissions);
  return PERMISSION_READ_PAIRS.filter(
    (pair) => granted.has(pair.write) && !granted.has(pair.read),
  ).map((pair) => ({ write: pair.write, read: pair.read }));
}
