import type { Prisma } from "@joda/db";
import type { TenantTx } from "../../db/withTenantTx.js";

// Cuentas de dinero (WP-T01, `0057_financial_accounts.sql`). Cada acceso conserva el predicado
// `tenant_id` (api.md, «Verificación de pertenencia»). Las escrituras van con SQL crudo
// parametrizado, así el SQLSTATE de una guarda llega estructurado al mapeador. El saldo
// (`account_balances`) nunca se escribe desde acá: lo proyecta la base.

export type AccountRow = Prisma.financial_accountsGetPayload<{
  include: { account_balances: true };
}>;
// La categoría y el origen de cada renglón (WP-T06b): el pedido del cobro o de la seña y la orden de
// compra del pago. Se leen con la RLS de cada tabla: lo que la sesión no puede ver llega vacío.
export const MOVEMENT_RELATIONS = {
  movement_categories: { select: { id: true, name: true, system_code: true } },
  payments: {
    select: {
      sale_order_id: true,
      customer_deposits: {
        select: {
          sale_order_id: true,
          customer_deposit_applications: {
            select: { sale_order_id: true },
            orderBy: [{ applied_at: "desc" }, { id: "desc" }],
            take: 1,
          },
        },
      },
    },
  },
  supplier_payments: { select: { purchase_order_id: true } },
} satisfies Prisma.account_movementsInclude;
export type AccountMovementRow = Prisma.account_movementsGetPayload<{
  include: typeof MOVEMENT_RELATIONS;
}>;

export const listAccounts = (
  tx: TenantTx,
  tenantId: string,
  includeArchived: boolean,
): Promise<AccountRow[]> =>
  tx.financial_accounts.findMany({
    where: { tenant_id: tenantId, ...(!includeArchived && { archived_at: null }) },
    orderBy: [{ is_cashbox: "desc" }, { name: "asc" }, { id: "asc" }],
    include: { account_balances: true },
  });

export const findAccount = (tx: TenantTx, tenantId: string, id: string) =>
  tx.financial_accounts.findFirst({
    where: { id, tenant_id: tenantId },
    include: { account_balances: true },
  });

/**
 * Bloquea la cuenta (`FOR UPDATE`) antes de leer su saldo para decidir. Todo movimiento toma la
 * cuenta `FOR SHARE` en su guarda, así que con este bloqueo no entra ninguno hasta el commit. Orden
 * único: la sesión de caja (si la hay), después la cuenta.
 */
export async function lockAccount(tx: TenantTx, tenantId: string, id: string): Promise<boolean> {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM app.financial_accounts
     WHERE id = ${id}::uuid AND tenant_id = ${tenantId}::uuid FOR UPDATE`;
  return rows.length === 1;
}

const CHART_FIELDS = {
  id: true,
  code: true,
  name: true,
  account_type: true,
  is_postable: true,
  is_active: true,
} as const;

export const findChartAccounts = (tx: TenantTx, tenantId: string, ids: readonly string[]) =>
  tx.chart_of_accounts.findMany({
    where: { tenant_id: tenantId, id: { in: [...ids] } },
    select: CHART_FIELDS,
  });

export const findChartAccountById = (tx: TenantTx, tenantId: string, id: string) =>
  tx.chart_of_accounts.findFirst({ where: { tenant_id: tenantId, id }, select: CHART_FIELDS });

export const findChartAccountByCode = (tx: TenantTx, tenantId: string, code: string) =>
  tx.chart_of_accounts.findFirst({ where: { tenant_id: tenantId, code }, select: CHART_FIELDS });

export async function insertAccount(
  tx: TenantTx,
  input: {
    tenantId: string;
    userId: string;
    name: string;
    type: string;
    currency: string;
    chartAccountId: string;
    createdAt: Date;
  },
): Promise<string> {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    INSERT INTO app.financial_accounts (tenant_id, name, account_type, currency, chart_account_id,
                                        created_at, created_by)
    VALUES (${input.tenantId}::uuid, ${input.name}, ${input.type}, ${input.currency},
            ${input.chartAccountId}::uuid, ${input.createdAt}, ${input.userId}::uuid)
    RETURNING id`;
  return rows[0]!.id;
}

export async function updateAccount(
  tx: TenantTx,
  input: { tenantId: string; id: string; name: string; type: string; chartAccountId: string },
): Promise<void> {
  await tx.$executeRaw`
    UPDATE app.financial_accounts
       SET name = ${input.name}, account_type = ${input.type},
           chart_account_id = ${input.chartAccountId}::uuid
     WHERE id = ${input.id}::uuid AND tenant_id = ${input.tenantId}::uuid`;
}

/** `archivedAt` y `archivedBy` van juntos: los dos para archivar, ninguno para reactivar. */
export async function setArchived(
  tx: TenantTx,
  input: { tenantId: string; id: string; archivedAt: Date | null; archivedBy: string | null },
): Promise<void> {
  await tx.$executeRaw`
    UPDATE app.financial_accounts
       SET archived_at = ${input.archivedAt}, archived_by = ${input.archivedBy}::uuid
     WHERE id = ${input.id}::uuid AND tenant_id = ${input.tenantId}::uuid`;
}

export async function insertMovement(
  tx: TenantTx,
  input: {
    tenantId: string;
    userId: string;
    accountId: string;
    sessionId: string | null;
    kind: "opening_balance" | "adjustment" | "reversal";
    direction: "in" | "out";
    currency: string;
    amountMinor: bigint;
    fxRateToPyg: string;
    amountPyg: bigint;
    concept: string;
    reversesMovementId: string | null;
    at: Date;
  },
): Promise<void> {
  await tx.$executeRaw`
    INSERT INTO app.account_movements (tenant_id, account_id, session_id, kind, direction, currency,
                                       amount_minor, fx_rate_to_pyg, amount_pyg, concept,
                                       reverses_movement_id, occurred_at, created_at, created_by)
    VALUES (${input.tenantId}::uuid, ${input.accountId}::uuid, ${input.sessionId}::uuid,
            ${input.kind}, ${input.direction}, ${input.currency}, ${input.amountMinor},
            ${input.fxRateToPyg}::numeric, ${input.amountPyg}, ${input.concept},
            ${input.reversesMovementId}::uuid, ${input.at}, ${input.at}, ${input.userId}::uuid)`;
}

export const findMovement = (tx: TenantTx, tenantId: string, id: string) =>
  tx.account_movements.findFirst({ where: { id, tenant_id: tenantId } });

/** Un movimiento con su categoría, tal como lo ve el extracto. */
export const findMovementWithCategory = (tx: TenantTx, tenantId: string, id: string) =>
  tx.account_movements.findFirst({
    where: { id, tenant_id: tenantId },
    include: MOVEMENT_RELATIONS,
  });

export const findReversals = (tx: TenantTx, tenantId: string, movementIds: readonly string[]) =>
  tx.account_movements.findMany({
    where: { tenant_id: tenantId, reverses_movement_id: { in: [...movementIds] } },
    select: { id: true, reverses_movement_id: true },
  });

/** El dinero de un pedido: su cobro y devoluciones, y las señas enganchadas o aplicadas a él. */
const ofSaleOrder = (saleOrderId: string): Prisma.account_movementsWhereInput => ({
  payments: {
    is: {
      OR: [
        { sale_order_id: saleOrderId },
        {
          customer_deposits: {
            some: {
              OR: [
                { sale_order_id: saleOrderId },
                { customer_deposit_applications: { some: { sale_order_id: saleOrderId } } },
              ],
            },
          },
        },
      ],
    },
  },
});

export const listMovements = (
  tx: TenantTx,
  input: {
    tenantId: string;
    accountId: string;
    from?: Date;
    to?: Date;
    categoryId?: string;
    saleOrderId?: string;
    depositId?: string;
    purchaseOrderId?: string;
    cursor?: string;
    limit: number;
  },
): Promise<AccountMovementRow[]> =>
  tx.account_movements.findMany({
    where: {
      tenant_id: input.tenantId,
      account_id: input.accountId,
      ...(input.categoryId && { category_id: input.categoryId }),
      // Cada filtro de origen va en su propio `AND`: dos a la vez se cumplen los dos.
      AND: [
        ...(input.saleOrderId ? [ofSaleOrder(input.saleOrderId)] : []),
        ...(input.depositId
          ? [{ payments: { is: { customer_deposits: { some: { id: input.depositId } } } } }]
          : []),
        ...(input.purchaseOrderId
          ? [{ supplier_payments: { is: { purchase_order_id: input.purchaseOrderId } } }]
          : []),
      ],
      occurred_at: {
        ...(input.from && { gte: input.from }),
        ...(input.to && { lt: input.to }),
      },
    },
    orderBy: [{ occurred_at: "desc" }, { id: "desc" }],
    ...(input.cursor && { cursor: { id: input.cursor }, skip: 1 }),
    take: input.limit + 1,
    include: MOVEMENT_RELATIONS,
  });

/** Las cuentas donde se puede cobrar, sin saldos: la única lectura de cuentas del vendedor. */
export const listCollectionAccounts = (tx: TenantTx) =>
  tx.$queryRaw<
    {
      account_id: string;
      name: string;
      account_type: string;
      currency: string;
      is_cashbox: boolean;
    }[]
  >`
    SELECT account_id, name, account_type, currency::text AS currency, is_cashbox
      FROM app.list_collection_accounts()`;

/** Las comisiones que el dueño configuró (WP-T04); un medio sin fila rige el valor del v2. */
export const listFeeRates = (tx: TenantTx, tenantId: string) =>
  tx.$queryRaw<{ method: string; rate_bp: number }[]>`
    SELECT method::text AS method, rate_bp
      FROM app.collection_fee_rates
     WHERE tenant_id = ${tenantId}::uuid`;

/** Fija la comisión de un medio. Las políticas piden escribir y leer cuentas (dueño). */
export async function upsertFeeRate(
  tx: TenantTx,
  input: { tenantId: string; userId: string; method: string; rateBp: number; now: Date },
): Promise<void> {
  await tx.$executeRaw`
    INSERT INTO app.collection_fee_rates (tenant_id, method, rate_bp, updated_at, updated_by)
    VALUES (${input.tenantId}::uuid, ${input.method}::app.payment_method, ${input.rateBp},
            ${input.now}, ${input.userId}::uuid)
    ON CONFLICT (tenant_id, method)
    DO UPDATE SET rate_bp = EXCLUDED.rate_bp, updated_at = EXCLUDED.updated_at,
                  updated_by = EXCLUDED.updated_by`;
}
