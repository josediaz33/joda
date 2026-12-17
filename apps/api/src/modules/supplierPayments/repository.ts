import type { TenantTx } from "../../db/withTenantTx.js";

// Pagos a proveedor (WP-T05, `0061_expenses_supplier_payments.sql`). Un pago es una fila de
// `supplier_payments` (en la moneda de la orden) más UN movimiento de `account_movements` (en la
// moneda de la cuenta), ligados por `supplier_payment_id`. Cada acceso conserva el predicado
// `tenant_id`. Las escrituras y las lecturas con joins van con SQL crudo parametrizado: así el
// SQLSTATE de una guarda llega estructurado al mapeador y los importes salen como `bigint`.

export interface OrderBalanceRow {
  currency: string;
  status: string;
  due_minor: bigint;
  paid_minor: bigint;
}

/**
 * Lo que se debe y lo pagado de UNA orden, de la función de la base (`app.supplier_order_balance`):
 * pide leer cuentas y leer la orden. `null` si la orden no existe en el tenant.
 */
export async function orderBalance(tx: TenantTx, orderId: string): Promise<OrderBalanceRow | null> {
  const rows = await tx.$queryRaw<OrderBalanceRow[]>`
    SELECT currency, status, due_minor, paid_minor FROM app.supplier_order_balance(${orderId}::uuid)`;
  return rows[0] ?? null;
}

/** El código de la orden (OC-…): lo único de la orden que el concepto del movimiento nombra. */
export async function orderCode(
  tx: TenantTx,
  tenantId: string,
  orderId: string,
): Promise<string | null> {
  const order = await tx.purchase_orders.findFirst({
    where: { id: orderId, tenant_id: tenantId },
    select: { code: true },
  });
  return order?.code ?? null;
}

export interface PaymentRow {
  id: string;
  purchase_order_id: string;
  kind: string;
  reverses_payment_id: string | null;
  currency: string;
  amount_minor: bigint;
  fx_rate_to_pyg: string;
  amount_pyg: bigint;
  reference: string | null;
  reason: string | null;
  occurred_at: Date;
  created_at: Date;
  created_by: string;
  /** Del movimiento de la cuenta. */
  account_id: string;
  session_id: string | null;
  movement_id: string;
  movement_kind: string;
  movement_direction: string;
  movement_currency: string;
  movement_amount_minor: bigint;
  movement_fx_rate_to_pyg: string;
  movement_amount_pyg: bigint;
}

/** El cambio como lo escribe el resto de la API: sin ceros de más (`7300.00000000` → `7300`). */
function plainFx(value: string): string {
  return value.includes(".") ? value.replace(/\.?0+$/, "") : value;
}

function tidy(row: PaymentRow): PaymentRow {
  return {
    ...row,
    fx_rate_to_pyg: plainFx(row.fx_rate_to_pyg),
    movement_fx_rate_to_pyg: plainFx(row.movement_fx_rate_to_pyg),
  };
}

/** Los pagos de una orden, del más reciente al más antiguo. */
export async function listPayments(
  tx: TenantTx,
  tenantId: string,
  orderId: string,
): Promise<PaymentRow[]> {
  const rows = await tx.$queryRaw<PaymentRow[]>`
    SELECT p.id, p.purchase_order_id, p.kind, p.reverses_payment_id, p.currency::text AS currency,
           p.amount_minor, p.fx_rate_to_pyg::text AS fx_rate_to_pyg, p.amount_pyg, p.reference,
           p.reason, p.occurred_at, p.created_at, p.created_by,
           m.account_id, m.session_id, m.id AS movement_id, m.kind AS movement_kind,
           m.direction AS movement_direction, m.currency::text AS movement_currency,
           m.amount_minor AS movement_amount_minor,
           m.fx_rate_to_pyg::text AS movement_fx_rate_to_pyg,
           m.amount_pyg AS movement_amount_pyg
      FROM app.supplier_payments p
      JOIN app.account_movements m ON m.supplier_payment_id = p.id AND m.tenant_id = p.tenant_id
     WHERE p.tenant_id = ${tenantId}::uuid AND p.purchase_order_id = ${orderId}::uuid
     ORDER BY p.created_at DESC, p.id DESC`;
  return rows.map(tidy);
}

/** Un pago por id (con su movimiento). */
export async function findPayment(
  tx: TenantTx,
  tenantId: string,
  paymentId: string,
): Promise<PaymentRow | null> {
  const rows = await tx.$queryRaw<PaymentRow[]>`
    SELECT p.id, p.purchase_order_id, p.kind, p.reverses_payment_id, p.currency::text AS currency,
           p.amount_minor, p.fx_rate_to_pyg::text AS fx_rate_to_pyg, p.amount_pyg, p.reference,
           p.reason, p.occurred_at, p.created_at, p.created_by,
           m.account_id, m.session_id, m.id AS movement_id, m.kind AS movement_kind,
           m.direction AS movement_direction, m.currency::text AS movement_currency,
           m.amount_minor AS movement_amount_minor,
           m.fx_rate_to_pyg::text AS movement_fx_rate_to_pyg,
           m.amount_pyg AS movement_amount_pyg
      FROM app.supplier_payments p
      JOIN app.account_movements m ON m.supplier_payment_id = p.id AND m.tenant_id = p.tenant_id
     WHERE p.tenant_id = ${tenantId}::uuid AND p.id = ${paymentId}::uuid`;
  return rows[0] === undefined ? null : tidy(rows[0]);
}

/** Inserta la fila del pago (o de su inverso) y devuelve su id. La base valida todo lo demás. */
export async function insertPayment(
  tx: TenantTx,
  input: {
    tenantId: string;
    userId: string;
    orderId: string;
    kind: "payment" | "reversal";
    reversesPaymentId: string | null;
    currency: string;
    amountMinor: bigint;
    fxRateToPyg: string;
    amountPyg: bigint;
    reference: string | null;
    reason: string | null;
    occurredAt: Date;
    createdAt: Date;
  },
): Promise<string> {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    INSERT INTO app.supplier_payments (tenant_id, purchase_order_id, kind, reverses_payment_id,
                                       currency, amount_minor, fx_rate_to_pyg, amount_pyg,
                                       reference, reason, occurred_at, created_at, created_by)
    VALUES (${input.tenantId}::uuid, ${input.orderId}::uuid, ${input.kind},
            ${input.reversesPaymentId}::uuid, ${input.currency}, ${input.amountMinor},
            ${input.fxRateToPyg}::numeric, ${input.amountPyg}, ${input.reference},
            ${input.reason}, ${input.occurredAt}, ${input.createdAt}, ${input.userId}::uuid)
    RETURNING id`;
  return rows[0]!.id;
}

/**
 * Inserta el movimiento de la cuenta del pago (o de su inverso). La categoría la pone la base
 * («Reposición», o la del original en el inverso). Va después de la fila del pago, que referencia.
 */
export async function insertPaymentMovement(
  tx: TenantTx,
  input: {
    tenantId: string;
    userId: string;
    paymentId: string;
    accountId: string;
    sessionId: string | null;
    kind: "regular" | "reversal";
    direction: "in" | "out";
    currency: string;
    amountMinor: bigint;
    fxRateToPyg: string;
    amountPyg: bigint;
    concept: string;
    reversesMovementId: string | null;
    occurredAt: Date;
    createdAt: Date;
  },
): Promise<void> {
  await tx.$executeRaw`
    INSERT INTO app.account_movements (tenant_id, account_id, session_id, kind, direction, currency,
                                       amount_minor, fx_rate_to_pyg, amount_pyg, concept,
                                       reverses_movement_id, supplier_payment_id, occurred_at,
                                       created_at, created_by)
    VALUES (${input.tenantId}::uuid, ${input.accountId}::uuid, ${input.sessionId}::uuid,
            ${input.kind}, ${input.direction}, ${input.currency}, ${input.amountMinor},
            ${input.fxRateToPyg}::numeric, ${input.amountPyg}, ${input.concept},
            ${input.reversesMovementId}::uuid, ${input.paymentId}::uuid, ${input.occurredAt},
            ${input.createdAt}, ${input.userId}::uuid)`;
}
