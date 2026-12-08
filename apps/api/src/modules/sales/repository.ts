import type { Prisma } from "@joda/db";
import type { SaleOrderStatus } from "@joda/domain";
import type { TenantTx } from "../../db/withTenantTx.js";

// `cogs_pyg` (el costo de lo vendido) no sale de esta capa: el vendedor lee los
// pedidos y no tiene permiso para ver costos (0037, WP-B11f). Omitirlo acá, y
// no solo en el mapper, evita que un campo nuevo del DTO lo exponga por descuido.
const ORDER_INCLUDE = {
  sale_order_lines: { omit: { cogs_pyg: true }, orderBy: { position: "asc" as const } },
  sale_order_transitions: { orderBy: { id: "asc" as const } },
  // Solo el nombre (WP-E08c): la lista y el detalle lo muestran. Ni el correo ni el teléfono.
  customers: { select: { full_name: true } },
} as const;
const ORDER_OMIT = { cogs_pyg: true } as const;

export type SaleOrderRow = Prisma.sale_ordersGetPayload<{
  include: typeof ORDER_INCLUDE;
  omit: typeof ORDER_OMIT;
}>;

// B10 volvió restrictiva la política de aislamiento RLS. Igual que en compras,
// cada acceso conserva el predicado `tenant_id`: una política futura más amplia
// no convierte un id relacionado en una referencia ajena.
export const findChannel = (tx: TenantTx, tenantId: string, id: string) =>
  tx.sales_channels.findFirst({
    where: { id, tenant_id: tenantId },
    select: { id: true, is_active: true },
  });

/** Todos los canales del tenant, activos o no: el admin decide qué muestra. Orden estable por código. */
export const listChannels = (tx: TenantTx, tenantId: string) =>
  tx.sales_channels.findMany({
    where: { tenant_id: tenantId },
    select: { id: true, code: true, name: true, stock_policy: true, is_active: true },
    orderBy: { code: "asc" },
  });

export type SalesChannelRow = Awaited<ReturnType<typeof listChannels>>[number];

export const findCustomer = (tx: TenantTx, tenantId: string, id: string) =>
  tx.customers.findFirst({
    where: { id, tenant_id: tenantId },
    select: { id: true, is_active: true },
  });

export const findVariants = (tx: TenantTx, tenantId: string, ids: string[]) =>
  tx.product_variants.findMany({
    where: { id: { in: ids }, tenant_id: tenantId },
    select: { id: true, uom: true, price_pyg: true, vat_rate: true, is_serialized: true },
  });

export const findSerialUnits = (tx: TenantTx, tenantId: string, ids: string[]) =>
  tx.serialized_units.findMany({
    where: { id: { in: ids }, tenant_id: tenantId },
    select: { id: true, variant_id: true, status: true },
  });

/**
 * Órdenes de fraccionamiento del pedido que no están canceladas: pendientes, en
 * curso o ejecutadas. Anular el pedido (`sales.order.refund`) las rechaza mientras
 * existan (caso borde 13; lo implementa WP-C21b). Cancelar el pedido ya no usa este
 * conteo: cancela las abiertas y rechaza solo las ejecutadas (WP-C13c).
 *
 * Se lee bajo RLS: la política de SELECT de `decant_work_orders` es por tenant (0046, decisión
 * provisional) y el vendedor la ve. Si una política futura la restringe por permiso, este
 * conteo daría 0 para él y la anulación pasaría en silencio.
 */
export const countNonCancelledDecantOrders = (
  tx: TenantTx,
  tenantId: string,
  saleOrderId: string,
) =>
  tx.decant_work_orders.count({
    where: { tenant_id: tenantId, sale_order_id: saleOrderId, status: { not: "cancelled" } },
  });

/**
 * Siguiente número de pedido del año, `VTA-2026-0001`. Toma un bloqueo de
 * asesoramiento por tenant hasta el final de la transacción: dos pedidos que
 * se crean a la vez no pueden leer el mismo máximo. Solo cuenta los códigos con
 * este formato; los que traiga la migración de datos (WP-D) con otro no estorban.
 */
export async function nextOrderSequence(
  tx: TenantTx,
  tenantId: string,
  year: string,
): Promise<number> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`sale_order_code:${tenantId}`}, 0))`;
  const pattern = `^VTA-${year}-([0-9]{1,9})$`;
  const rows = await tx.$queryRaw<{ next: number }[]>`
    SELECT (COALESCE(MAX(substring(code FROM ${pattern})::bigint), 0) + 1)::int AS next
      FROM app.sale_orders
     WHERE tenant_id = ${tenantId}::uuid AND code ~ ${pattern}`;
  return rows[0]!.next;
}

export const findOrder = (tx: TenantTx, tenantId: string, id: string) =>
  tx.sale_orders.findFirst({
    where: { id, tenant_id: tenantId },
    include: ORDER_INCLUDE,
    omit: ORDER_OMIT,
  });

export const listOrders = (
  tx: TenantTx,
  input: {
    tenantId: string;
    cursor?: string;
    limit: number;
    status?: SaleOrderStatus;
    customerId?: string;
    ids?: readonly string[];
  },
) =>
  tx.sale_orders.findMany({
    where: {
      tenant_id: input.tenantId,
      status: input.status,
      customer_id: input.customerId,
      ...(input.ids && { id: { in: [...input.ids] } }),
    },
    orderBy: [{ created_at: "desc" }, { id: "desc" }],
    ...(input.cursor && { cursor: { id: input.cursor }, skip: 1 }),
    take: input.limit + 1,
    include: ORDER_INCLUDE,
    omit: ORDER_OMIT,
  });

export async function createOrder(
  tx: TenantTx,
  data: Prisma.sale_ordersUncheckedCreateInput,
  lines: Omit<Prisma.sale_order_linesCreateManyInput, "sale_order_id">[],
): Promise<string> {
  const row = await tx.sale_orders.create({ data, select: { id: true } });
  await tx.sale_order_lines.createMany({
    data: lines.map((line) => ({ ...line, sale_order_id: row.id })),
  });
  return row.id;
}

/** Serializa transiciones y borrados concurrentes sobre el mismo pedido antes de leer su estado. */
export async function lockOrder(tx: TenantTx, tenantId: string, id: string): Promise<void> {
  await tx.$queryRaw`SELECT id FROM app.sale_orders WHERE id = ${id}::uuid AND tenant_id = ${tenantId}::uuid FOR UPDATE`;
}

/**
 * Cambia el estado solo si el pedido sigue en el que se leyó. Cero filas: la
 * política de UPDATE lo ocultó o alguien lo movió antes (el bloqueo de arriba
 * lo vuelve improbable, esto lo hace imposible).
 */
export async function updateOrderStatus(
  tx: TenantTx,
  tenantId: string,
  id: string,
  from: SaleOrderStatus,
  data: {
    status: SaleOrderStatus;
    placedAt?: Date;
    cancelledAt?: Date;
    confirmedAt?: Date;
    /**
     * El COGS de lo que consume la confirmación: SE SUMA al del pedido (WP-C19b). Desde WP-C19g un
     * decant con línea de venta solo se ejecuta con el pedido cobrado, así que no hay costo previo
     * de decant; se suma igual por defensa (una orden heredada de antes de la regla).
     */
    cogsPygToAdd?: bigint;
  },
): Promise<boolean> {
  const result = await tx.sale_orders.updateMany({
    where: { id, tenant_id: tenantId, status: from },
    data: {
      status: data.status,
      ...(data.placedAt && { placed_at: data.placedAt }),
      ...(data.cancelledAt && { cancelled_at: data.cancelledAt }),
      ...(data.confirmedAt && { confirmed_at: data.confirmedAt }),
      ...(data.cogsPygToAdd !== undefined && { cogs_pyg: { increment: data.cogsPygToAdd } }),
    },
  });
  return result.count === 1;
}

/**
 * `delete` y no `deleteMany`: con el cliente tipado, una FK que impide borrar
 * (la seña de 0034) llega como `P2003` con el nombre de la restricción, que es
 * lo que el mapeador de errores necesita para decir qué pasó. Sin la fila (la
 * política de DELETE la oculta) lanza `P2025`.
 */
export const removeOrder = (tx: TenantTx, tenantId: string, id: string) =>
  tx.sale_orders.delete({ where: { id, tenant_id: tenantId }, select: { id: true } });

/**
 * Cancela el pedido con SQL crudo: si la base rechaza la cancelación (0044: el pedido tiene señas
 * aplicadas que quien cancela no puede leer), el error llega con su SQLSTATE y el mapeador lo
 * traduce. Un `updateMany` de Prisma lo envolvería sin código y respondería 500.
 */
export async function cancelOrder(
  tx: TenantTx,
  tenantId: string,
  id: string,
  from: SaleOrderStatus,
  cancelledAt: Date,
): Promise<boolean> {
  const count = await tx.$executeRaw`
    UPDATE app.sale_orders SET status = 'cancelled'::app.sale_order_status, cancelled_at = ${cancelledAt}
     WHERE id = ${id}::uuid AND tenant_id = ${tenantId}::uuid
       AND status = ${from}::app.sale_order_status`;
  return count === 1;
}

export const insertTransition = (
  tx: TenantTx,
  data: Prisma.sale_order_transitionsUncheckedCreateInput,
) => tx.sale_order_transitions.create({ data });

// ---------------------------------------------------------------------
// Confirmación de la venta — WP-C19 (RF-VTA-05, RF-VTA-06).
// ---------------------------------------------------------------------

/** Lo que la confirmación necesita de la variante de cada línea para decidir cómo se consume. */
export const findVariantsForConfirmation = (tx: TenantTx, tenantId: string, ids: string[]) =>
  tx.product_variants.findMany({
    where: { id: { in: ids }, tenant_id: tenantId },
    select: {
      id: true,
      sku: true,
      uom: true,
      variant_type: true,
      production_mode: true,
      is_serialized: true,
      allocation_policy: true,
    },
  });

/** Las unidades serializadas elegidas por las líneas, con el lote del que salen. */
export const findSerialUnitsForConfirmation = (tx: TenantTx, tenantId: string, ids: string[]) =>
  tx.serialized_units.findMany({
    where: { id: { in: ids }, tenant_id: tenantId },
    select: { id: true, variant_id: true, lot_id: true, status: true },
  });

/**
 * Cuánto tiene reservado y vivo ESTE pedido por variante. «Viva» es la definición
 * de `v_stock_available` (`released_at IS NULL AND expires_at > now()` con el
 * `now()` de la base, RN-RES-03): el disponible de la variante ya descuenta esto,
 * y el pedido que consume tiene derecho a ello.
 */
export async function sumLiveReservedByVariantOfOrder(
  tx: TenantTx,
  tenantId: string,
  orderId: string,
): Promise<Map<string, number>> {
  const rows = await tx.$queryRaw<{ variant_id: string; reserved: Prisma.Decimal }[]>`
    SELECT r.variant_id, sum(r.qty) AS reserved
      FROM app.stock_reservations r
     WHERE r.tenant_id = ${tenantId}::uuid
       AND r.reference_type = 'sale_order'
       AND r.reference_id = ${orderId}::uuid
       AND r.released_at IS NULL
       AND r.expires_at > now()
     GROUP BY r.variant_id`;
  return new Map(rows.map((row) => [row.variant_id, row.reserved.toNumber()]));
}

/** Las unidades serializadas con una reserva viva de OTRO origen: prometidas a otro cliente. */
export async function listSerialUnitsReservedByOthers(
  tx: TenantTx,
  tenantId: string,
  serialUnitIds: readonly string[],
  orderId: string,
): Promise<string[]> {
  if (serialUnitIds.length === 0) return [];
  const rows = await tx.$queryRaw<{ serial_unit_id: string }[]>`
    SELECT DISTINCT r.serial_unit_id
      FROM app.stock_reservations r
     WHERE r.tenant_id = ${tenantId}::uuid
       AND r.serial_unit_id = ANY(${[...serialUnitIds]}::uuid[])
       AND r.released_at IS NULL
       AND r.expires_at > now()
       AND NOT (r.reference_type = 'sale_order' AND r.reference_id = ${orderId}::uuid)`;
  return rows.map((row) => row.serial_unit_id);
}

/**
 * Pasa la unidad a `sold` y la liga a la línea (RN-VTA-04), solo si sigue
 * `available`: la guarda va en el `WHERE`, no en una lectura previa. Devuelve
 * `false` si no la tomó (otro la vendió o la sacó de circulación).
 */
export async function markSerialUnitSold(
  tx: TenantTx,
  tenantId: string,
  unitId: string,
  lineId: string,
): Promise<boolean> {
  const result = await tx.serialized_units.updateMany({
    where: { id: unitId, tenant_id: tenantId, status: "available" },
    data: { status: "sold", sold_order_line_id: lineId },
  });
  return result.count === 1;
}

/** Guarda el COGS de cada línea (la suma de sus capas): una sentencia, no una por línea. */
export async function setLinesCogs(
  tx: TenantTx,
  tenantId: string,
  lines: readonly { readonly id: string; readonly cogsPyg: bigint }[],
): Promise<void> {
  if (lines.length === 0) return;
  await tx.$executeRaw`
    UPDATE app.sale_order_lines l
       SET cogs_pyg = v.cogs
      FROM unnest(${lines.map((line) => line.id)}::uuid[], ${lines.map((line) => line.cogsPyg)}::bigint[])
           AS v(id, cogs)
     WHERE l.id = v.id AND l.tenant_id = ${tenantId}::uuid`;
}

/**
 * Las líneas del pedido que ya tienen una orden de fraccionamiento sin cancelar
 * (el índice único de 0039 admite una por línea): `plan` pudo haberlas
 * planificado antes de la confirmación y no se duplican.
 */
export async function listLinesWithActiveDecantOrder(
  tx: TenantTx,
  tenantId: string,
  lineIds: readonly string[],
): Promise<Set<string>> {
  if (lineIds.length === 0) return new Set();
  const rows = await tx.decant_work_orders.findMany({
    where: {
      tenant_id: tenantId,
      sale_order_line_id: { in: [...lineIds] },
      status: { not: "cancelled" },
    },
    select: { sale_order_line_id: true },
  });
  return new Set(
    rows.flatMap((row) => (row.sale_order_line_id === null ? [] : [row.sale_order_line_id])),
  );
}

/**
 * Si la sesión tiene el permiso, con la misma función que usan las políticas y las funciones
 * `SECURITY DEFINER` (`app.has_permission`: exige además una sesión de personal viva). Sirve para
 * fallar ANTES de escribir cuando un paso posterior de la transacción pide otro permiso.
 */
export async function sessionHasPermission(tx: TenantTx, code: string): Promise<boolean> {
  const rows = await tx.$queryRaw<{ allowed: boolean }[]>`
    SELECT app.has_permission(${code}) AS allowed`;
  return rows[0]?.allowed === true;
}

// ---------------------------------------------------------------------
// Anulación por reversión — WP-C21 (RF-VTA-09, RN-VTA-03).
// ---------------------------------------------------------------------

/** El valor de `inventory_movements.reference_type` de lo que mueve una venta (lo escribe `insertSaleMovementWithLayer`). */
const SALE_ORDER_MOVEMENT_REFERENCE = "sale_order";

/** Una salida `sale` del pedido y si ya tiene su devolución. Costos: el servicio no los copia a nada que salga. */
export interface SaleMovementToReverse {
  readonly id: bigint;
  readonly lot_id: string;
  readonly variant_id: string;
  readonly serial_unit_id: string | null;
  readonly sale_order_line_id: string | null;
  readonly total_cost_pyg: bigint | null;
  readonly already_reversed: boolean;
}

/**
 * Las salidas `sale` que escribió la confirmación del pedido (RN-VTA-07: `reference_type =
 * 'sale_order'`, `reference_id` el pedido), por `id`. Una por capa de costo de cada línea. Lo lee
 * `inventory.stock:read` (0037): el servicio lo comprueba antes. El decant NO entra acá: su costo lo
 * escribe la ejecución, con movimientos de otro tipo (RN-FRA-03).
 */
export const listSaleMovementsOfOrder = (tx: TenantTx, tenantId: string, orderId: string) =>
  tx.$queryRaw<SaleMovementToReverse[]>`
    SELECT m.id, m.lot_id, m.variant_id, m.serial_unit_id, m.sale_order_line_id, m.total_cost_pyg,
           EXISTS (SELECT 1 FROM app.inventory_movements r
                    WHERE r.reverses_movement_id = m.id AND r.tenant_id = m.tenant_id) AS already_reversed
      FROM app.inventory_movements m
     WHERE m.tenant_id = ${tenantId}::uuid
       AND m.movement_type = 'sale'
       AND m.reference_type = ${SALE_ORDER_MOVEMENT_REFERENCE}
       AND m.reference_id = ${orderId}::uuid
     ORDER BY m.id`;

/**
 * Estado y tipo de variante de los lotes a los que vuelve la mercadería, leídos CON los lotes ya
 * bloqueados. Sin costos: solo lo que decide si el lote puede recibir la devolución.
 */
export const findLotsForReturn = (tx: TenantTx, tenantId: string, lotIds: readonly string[]) =>
  tx.inventory_lots.findMany({
    where: { id: { in: [...lotIds] }, tenant_id: tenantId },
    select: { id: true, status: true, product_variants: { select: { variant_type: true } } },
  });

/** Las unidades serializadas que la venta movió, con el vínculo que la confirmación les dejó. */
export const findSerialUnitsForReturn = (tx: TenantTx, tenantId: string, ids: readonly string[]) =>
  tx.serialized_units.findMany({
    where: { id: { in: [...ids] }, tenant_id: tenantId },
    select: { id: true, status: true, sold_order_line_id: true },
  });

/**
 * La unidad vuelve en estado `returned` y se suelta de la línea, solo si sigue `sold` y ligada a
 * ESA línea: la guarda va en el `WHERE`. NO vuelve a `available`: el caso borde 14 de
 * `docs/domain-rules.md` dice que la unidad vuelve con su serial y el destino lo determina la
 * inspección (`returned → available` lo libera WP-C21d). Devuelve cuántas tomó; el servicio exige
 * que sean todas. Una sentencia, no una por unidad.
 */
export async function markSerialUnitsReturned(
  tx: TenantTx,
  tenantId: string,
  units: readonly { readonly id: string; readonly lineId: string }[],
): Promise<number> {
  if (units.length === 0) return 0;
  return tx.$executeRaw`
    UPDATE app.serialized_units u
       SET status = 'returned', sold_order_line_id = NULL
      FROM unnest(${units.map((unit) => unit.id)}::uuid[], ${units.map((unit) => unit.lineId)}::uuid[])
           AS v(id, line_id)
     WHERE u.id = v.id AND u.tenant_id = ${tenantId}::uuid
       AND u.status = 'sold' AND u.sold_order_line_id = v.line_id`;
}

/**
 * Efectos de la venta que esta anulación NO sabe revertir: asientos de la venta, aplicaciones de
 * señas, cobros (`payments` que no fallaron) y documentos fiscales emitidos (cola, enviado,
 * aprobado o en contingencia: un documento fiscal no se anula con un movimiento de inventario,
 * hace falta una nota de crédito, RN-FIS-01). Desde WP-C20 la API escribe aplicaciones de seña
 * (los demás todavía no: no hay motor de posteo ni módulos de pagos o fiscal); si aparece uno, la
 * anulación se rechaza en vez de dejar contabilidad, caja o fisco desfasados del inventario. Se lee
 * BAJO RLS: los asientos piden `accounting.journal:read` y las aplicaciones de seña, desde 0044,
 * `accounting.deposit:read` (`payments` y `fiscal_documents` solo piden tenant). Quien no lee una de
 * esas tablas ve cero filas y la guarda quedaría ciega: por eso `refundOrder` exige ambos permisos
 * antes de leer, y la base rechaza igual pasar a `refunded` con señas aplicadas (0044).
 */
export async function countUnrevertableEffects(
  tx: TenantTx,
  tenantId: string,
  orderId: string,
): Promise<{
  journalEntries: number;
  depositApplications: number;
  payments: number;
  fiscalDocuments: number;
}> {
  const rows = await tx.$queryRaw<
    {
      journal_entries: number;
      deposit_applications: number;
      payments: number;
      fiscal_documents: number;
    }[]
  >`
    SELECT
      (SELECT count(*)::int FROM app.journal_entries j
        WHERE j.tenant_id = ${tenantId}::uuid AND j.source_type = 'sale_order'
          AND j.source_id = ${orderId}::uuid AND j.reverses_id IS NULL
          AND j.status <> 'reversed') AS journal_entries,
      (SELECT count(*)::int FROM app.customer_deposit_applications d
        WHERE d.tenant_id = ${tenantId}::uuid AND d.sale_order_id = ${orderId}::uuid)
        AS deposit_applications,
      (SELECT count(*)::int FROM app.payments p
        WHERE p.tenant_id = ${tenantId}::uuid AND p.sale_order_id = ${orderId}::uuid
          AND p.status <> 'failed') AS payments,
      (SELECT count(*)::int FROM app.fiscal_documents f
        WHERE f.tenant_id = ${tenantId}::uuid AND f.sale_order_id = ${orderId}::uuid
          AND f.status IN ('queued', 'sent', 'approved', 'contingency')) AS fiscal_documents`;
  return {
    journalEntries: rows[0]?.journal_entries ?? 0,
    depositApplications: rows[0]?.deposit_applications ?? 0,
    payments: rows[0]?.payments ?? 0,
    fiscalDocuments: rows[0]?.fiscal_documents ?? 0,
  };
}

/**
 * Descuenta de cada línea lo que se revirtió de su costo y del pedido el total: `cogs_pyg` es lo
 * que la venta le costó al negocio, y una venta anulada no le costó nada (RN-VTA-07: el COGS del pedido es la suma de sus líneas). Resta, no
 * pisa con cero: un costo que no vino de estas salidas (un decant ejecutado, que bloquea la
 * anulación hoy) no se pierde si mañana pudiera coexistir. Devuelve `true` si el pedido cierra
 * contra la suma de sus líneas, que es la identidad que el servicio exige antes de confirmar.
 */
export async function subtractReversedCogs(
  tx: TenantTx,
  tenantId: string,
  orderId: string,
  perLine: readonly { readonly lineId: string; readonly cogsPyg: bigint }[],
): Promise<boolean> {
  if (perLine.length > 0) {
    await tx.$executeRaw`
      UPDATE app.sale_order_lines l
         SET cogs_pyg = l.cogs_pyg - v.cogs
        FROM unnest(${perLine.map((line) => line.lineId)}::uuid[], ${perLine.map((line) => line.cogsPyg)}::bigint[])
             AS v(id, cogs)
       WHERE l.id = v.id AND l.tenant_id = ${tenantId}::uuid AND l.sale_order_id = ${orderId}::uuid`;
    const total = perLine.reduce((sum, line) => sum + line.cogsPyg, 0n);
    await tx.$executeRaw`
      UPDATE app.sale_orders SET cogs_pyg = cogs_pyg - ${total}::bigint
       WHERE id = ${orderId}::uuid AND tenant_id = ${tenantId}::uuid`;
  }
  const rows = await tx.$queryRaw<{ balanced: boolean }[]>`
    SELECT (o.cogs_pyg = COALESCE((SELECT sum(l.cogs_pyg) FROM app.sale_order_lines l
                                    WHERE l.sale_order_id = o.id), 0)) AS balanced
      FROM app.sale_orders o
     WHERE o.id = ${orderId}::uuid AND o.tenant_id = ${tenantId}::uuid`;
  return rows[0]?.balanced === true;
}
