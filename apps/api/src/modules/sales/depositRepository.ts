import type { Prisma } from "@joda/db";
import type { UnpostedReason } from "@joda/domain";
import type { TenantTx } from "../../db/withTenantTx.js";

// Señas de clientes (WP-C20). Cada acceso conserva el predicado `tenant_id`: una
// política futura más amplia no convierte un id relacionado en una referencia ajena
// (api.md, «Verificación de pertenencia»).

const DEPOSIT_INCLUDE = {
  customer_deposit_applications: {
    orderBy: [{ applied_at: "asc" as const }, { id: "asc" as const }],
  },
};

export type DepositRow = Prisma.customer_depositsGetPayload<{ include: typeof DEPOSIT_INCLUDE }>;

export const findDeposit = (tx: TenantTx, tenantId: string, id: string) =>
  tx.customer_deposits.findFirst({
    where: { id, tenant_id: tenantId },
    include: DEPOSIT_INCLUDE,
  });

export const listDeposits = (
  tx: TenantTx,
  input: {
    tenantId: string;
    cursor?: string;
    limit: number;
    customerId?: string;
    saleOrderId?: string;
  },
) =>
  tx.customer_deposits.findMany({
    where: {
      tenant_id: input.tenantId,
      customer_id: input.customerId,
      sale_order_id: input.saleOrderId,
    },
    orderBy: [{ created_at: "desc" }, { id: "desc" }],
    ...(input.cursor && { cursor: { id: input.cursor }, skip: 1 }),
    take: input.limit + 1,
    include: DEPOSIT_INCLUDE,
  });

/**
 * Bloquea la seña (`FOR UPDATE`) antes de leer su saldo. Devuelve `false` si no hay fila
 * visible: bajo RLS, un `FOR UPDATE` no bloquea lo que la política de UPDATE no deja ver,
 * y seguir sin el bloqueo dejaría pasar dos aplicaciones concurrentes. RN-RES-07: el pedido
 * se bloquea antes (`lockOrder`), la seña después.
 */
export async function lockDeposit(tx: TenantTx, tenantId: string, id: string): Promise<boolean> {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM app.customer_deposits
     WHERE id = ${id}::uuid AND tenant_id = ${tenantId}::uuid FOR UPDATE`;
  return rows.length === 1;
}

/** Lo que el pedido aporta a una aplicación: su cliente, su estado y su total. */
export const findOrderForDeposit = (tx: TenantTx, tenantId: string, id: string) =>
  tx.sale_orders.findFirst({
    where: { id, tenant_id: tenantId },
    select: { id: true, customer_id: true, status: true, total_pyg: true },
  });

export const findCustomer = (tx: TenantTx, tenantId: string, id: string) =>
  tx.customers.findFirst({
    where: { id, tenant_id: tenantId },
    select: { id: true, is_active: true },
  });

/** Lo ya aplicado al pedido por todas las señas (RN-SEN-03). */
export async function sumAppliedToOrder(
  tx: TenantTx,
  tenantId: string,
  saleOrderId: string,
): Promise<bigint> {
  const result = await tx.customer_deposit_applications.aggregate({
    where: { tenant_id: tenantId, sale_order_id: saleOrderId },
    _sum: { amount_pyg: true },
  });
  return result._sum.amount_pyg ?? 0n;
}

export const countApplicationsOfOrder = (tx: TenantTx, tenantId: string, saleOrderId: string) =>
  tx.customer_deposit_applications.count({
    where: { tenant_id: tenantId, sale_order_id: saleOrderId },
  });

export const insertDeposit = (tx: TenantTx, data: Prisma.customer_depositsUncheckedCreateInput) =>
  tx.customer_deposits.create({ data, include: DEPOSIT_INCLUDE });

export const insertApplication = (
  tx: TenantTx,
  data: Prisma.customer_deposit_applicationsUncheckedCreateInput,
) => tx.customer_deposit_applications.create({ data, select: { id: true } });

/**
 * El contador de lo aplicado sube SOLO por esta vía, en la misma transacción que inserta la
 * aplicación (la base exige que coincida con la suma al COMMIT, 0044). Cero filas: la política
 * de UPDATE ocultó la seña (sin `accounting.deposit:write`).
 */
export async function addApplied(
  tx: TenantTx,
  tenantId: string,
  id: string,
  amountPyg: bigint,
): Promise<boolean> {
  const result = await tx.customer_deposits.updateMany({
    where: { id, tenant_id: tenantId },
    data: { applied_pyg: { increment: amountPyg } },
  });
  return result.count === 1;
}

export async function addRefunded(
  tx: TenantTx,
  tenantId: string,
  id: string,
  amountPyg: bigint,
): Promise<boolean> {
  const result = await tx.customer_deposits.updateMany({
    where: { id, tenant_id: tenantId },
    data: { refunded_pyg: { increment: amountPyg } },
  });
  return result.count === 1;
}

/** Desengancha la seña del pedido (la FK de 0034 es RESTRICT: sin esto el borrador no se borra). */
export async function clearSaleOrder(
  tx: TenantTx,
  tenantId: string,
  id: string,
  fromSaleOrderId: string,
): Promise<boolean> {
  const result = await tx.customer_deposits.updateMany({
    where: { id, tenant_id: tenantId, sale_order_id: fromSaleOrderId },
    data: { sale_order_id: null },
  });
  return result.count === 1;
}

/** La regla de posteo del evento, si existe (RN-CTB-05: apagada o ausente, el evento va a la bandeja). */
export const findPostingRule = (tx: TenantTx, tenantId: string, code: string) =>
  tx.posting_rules.findFirst({
    where: { tenant_id: tenantId, code },
    select: { is_enabled: true },
  });

/** Un hecho contable que todavía no es asiento: queda visible y reprocesable, nunca perdido (RN-CTB-05). */
export const insertUnpostedEvent = (
  tx: TenantTx,
  data: {
    tenantId: string;
    eventCode: string;
    sourceType: string;
    sourceId: string;
    payload: Prisma.InputJsonValue;
    reason: UnpostedReason;
    occurredAt: Date;
  },
) =>
  // `createMany` y no `create`: sin `RETURNING`. Desde 0053 (WP-B11g) la bandeja la lee solo
  // `accounting.journal:read` (trae costos), y quien escribe el hecho (el vendedor, al registrar una seña) no la lee.
  tx.unposted_events.createMany({
    data: [
      {
        tenant_id: data.tenantId,
        event_code: data.eventCode,
        source_type: data.sourceType,
        source_id: data.sourceId,
        payload: data.payload,
        reason: data.reason,
        occurred_at: data.occurredAt,
      },
    ],
  });
