import type { TenantTx } from "../../db/withTenantTx.js";

// Cobros y devoluciones a una cuenta (WP-T04, `0060_collections_to_accounts.sql`). Cada acceso
// conserva el predicado `tenant_id` (api.md, «Verificación de pertenencia»). Las escrituras van con
// SQL crudo parametrizado: así el SQLSTATE de una guarda llega estructurado al mapeador.
//
// EL VENDEDOR NO LEE EL LEDGER. Por eso los movimientos se insertan SIN `RETURNING` (su política de
// INSERT no pide lectura) y las lecturas que necesita para decidir —la sesión de caja, la comisión,
// las cuentas donde cobrar— son funciones de la base que no devuelven saldos ni filas del ledger.

export interface CollectionAccountRow {
  account_id: string;
  name: string;
  account_type: string;
  currency: string;
  is_cashbox: boolean;
}

/** Las cuentas donde se puede cobrar, sin saldos (`app.list_collection_accounts`). */
export const listCollectionAccounts = (tx: TenantTx) =>
  tx.$queryRaw<CollectionAccountRow[]>`
    SELECT account_id, name, account_type, currency::text AS currency, is_cashbox
      FROM app.list_collection_accounts()`;

/**
 * La sesión de caja abierta, bloqueada (`FOR UPDATE`): lo PRIMERO que toma un cobro o una devolución
 * en efectivo, antes que el cobro y las cuentas. `null` si la caja está cerrada. 42501 si quien llama
 * no cobra ni devuelve.
 */
export async function lockOpenCashSession(tx: TenantTx): Promise<string | null> {
  const rows = await tx.$queryRaw<{ id: string | null }[]>`
    SELECT app.lock_open_cash_session() AS id`;
  return rows[0]?.id ?? null;
}

/**
 * La comisión vigente del medio (la configurada o la del v2), en puntos básicos. `null` si quien
 * llama no cobra ni administra cuentas: no se asume cero.
 */
export async function feeRateBp(tx: TenantTx, method: string): Promise<number | null> {
  const rows = await tx.$queryRaw<{ rate: number | null }[]>`
    SELECT app.collection_fee_rate_bp(${method}::app.payment_method) AS rate`;
  return rows[0]?.rate ?? null;
}

export interface PaymentRow {
  id: string;
  sale_order_id: string | null;
  method: string;
  provider: string | null;
  status: string;
  amount_pyg: bigint;
  account_id: string;
  fee_pyg: bigint;
}

/** El cobro a una cuenta de un pedido, con su estado (a lo sumo uno: índice único de 0060). */
export async function findOrderPayment(
  tx: TenantTx,
  tenantId: string,
  orderId: string,
): Promise<PaymentRow | null> {
  const rows = await tx.$queryRaw<PaymentRow[]>`
    SELECT id, sale_order_id, method::text AS method, provider, status::text AS status, amount_pyg::bigint AS amount_pyg,
           account_id, fee_pyg::bigint AS fee_pyg
      FROM app.payments
     WHERE tenant_id = ${tenantId}::uuid AND sale_order_id = ${orderId}::uuid
       AND account_id IS NOT NULL`;
  return rows[0] ?? null;
}

/** El cobro de una seña, por su id. */
export async function findPayment(
  tx: TenantTx,
  tenantId: string,
  id: string,
): Promise<PaymentRow | null> {
  const rows = await tx.$queryRaw<PaymentRow[]>`
    SELECT id, sale_order_id, method::text AS method, provider, status::text AS status, amount_pyg::bigint AS amount_pyg,
           account_id, fee_pyg::bigint AS fee_pyg
      FROM app.payments
     WHERE tenant_id = ${tenantId}::uuid AND id = ${id}::uuid AND account_id IS NOT NULL`;
  return rows[0] ?? null;
}

export async function insertPayment(
  tx: TenantTx,
  input: {
    tenantId: string;
    saleOrderId: string | null;
    method: string;
    provider: string | null;
    amountPyg: bigint;
    accountId: string;
    feeRateBp: number;
    feePyg: bigint;
    capturedAt: Date;
    createdAt: Date;
  },
): Promise<string> {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    INSERT INTO app.payments (tenant_id, sale_order_id, method, provider, status, amount_pyg,
                              captured_at, created_at, account_id, fee_rate_bp, fee_pyg)
    VALUES (${input.tenantId}::uuid, ${input.saleOrderId}::uuid, ${input.method}::app.payment_method,
            ${input.provider}, 'captured', ${input.amountPyg}, ${input.capturedAt},
            ${input.createdAt}, ${input.accountId}::uuid, ${input.feeRateBp}, ${input.feePyg})
    RETURNING id`;
  return rows[0]!.id;
}

/**
 * El movimiento de un cobro (entrada, comisión o devolución). Sin `RETURNING`: quien cobra no lee el
 * ledger. La categoría no se manda: la pone la base por componente.
 */
export async function insertPaymentMovement(
  tx: TenantTx,
  input: {
    tenantId: string;
    userId: string;
    paymentId: string;
    component: "collection" | "fee" | "refund";
    accountId: string;
    sessionId: string | null;
    amountPyg: bigint;
    concept: string;
    occurredAt: Date;
    createdAt: Date;
  },
): Promise<void> {
  const direction = input.component === "collection" ? "in" : "out";
  await tx.$executeRaw`
    INSERT INTO app.account_movements (tenant_id, account_id, session_id, kind, direction, currency,
                                       amount_minor, fx_rate_to_pyg, amount_pyg, concept,
                                       occurred_at, created_at, created_by, payment_id,
                                       payment_component)
    VALUES (${input.tenantId}::uuid, ${input.accountId}::uuid, ${input.sessionId}::uuid, 'regular',
            ${direction}, 'PYG', ${input.amountPyg}, 1, ${input.amountPyg}, ${input.concept},
            ${input.occurredAt}, ${input.createdAt}, ${input.userId}::uuid,
            ${input.paymentId}::uuid, ${input.component})`;
}

/** Pasa el cobro a devuelto cuando ya se devolvió todo (la base lo comprueba). */
export async function markPaymentRefunded(
  tx: TenantTx,
  tenantId: string,
  id: string,
): Promise<void> {
  await tx.$executeRaw`
    UPDATE app.payments SET status = 'refunded'
     WHERE id = ${id}::uuid AND tenant_id = ${tenantId}::uuid AND status = 'captured'`;
}
