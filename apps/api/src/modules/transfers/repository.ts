import type { Prisma } from "@joda/db";
import type { TenantTx } from "../../db/withTenantTx.js";

// Transferencias entre cuentas (WP-T03, `0059_account_transfers.sql`). Una transferencia son dos
// filas de `account_movements` ligadas por `transfer_id`; no hay tabla de cabecera. Cada acceso
// conserva el predicado `tenant_id` (api.md, «Verificación de pertenencia»). Las escrituras van con
// SQL crudo parametrizado: así el SQLSTATE de una guarda llega estructurado al mapeador.

export type LegRow = Prisma.account_movementsGetPayload<object>;

/** Las patas de una transferencia, en el orden en que se insertaron (ascendente de cuenta). */
export const findLegs = (tx: TenantTx, tenantId: string, transferId: string) =>
  tx.account_movements.findMany({
    where: { tenant_id: tenantId, transfer_id: transferId },
    orderBy: [{ account_id: "asc" }],
  });

/** Los inversos de unas patas: dicen qué transferencia las anuló. */
export const findReversalLegs = (tx: TenantTx, tenantId: string, legIds: readonly string[]) =>
  tx.account_movements.findMany({
    where: { tenant_id: tenantId, reverses_movement_id: { in: [...legIds] } },
    select: { id: true, transfer_id: true, reverses_movement_id: true },
  });

/** Las patas originales que anula un inverso: dicen a qué transferencia anula. */
export const findOriginalLegs = (tx: TenantTx, tenantId: string, legIds: readonly string[]) =>
  tx.account_movements.findMany({
    where: { tenant_id: tenantId, id: { in: [...legIds] } },
    select: { id: true, transfer_id: true },
  });

/**
 * Inserta UNA pata. La primera de una transferencia no trae `transferId` y la base le pone el id
 * (`gen_random_uuid()`); la segunda lo repite. Devuelve el `transfer_id`. Las patas se insertan en
 * orden ascendente de cuenta: lo exige la base.
 */
export async function insertLeg(
  tx: TenantTx,
  input: {
    tenantId: string;
    userId: string;
    transferId: string | null;
    accountId: string;
    sessionId: string | null;
    kind: "transfer" | "reversal";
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
): Promise<string> {
  const rows = await tx.$queryRaw<{ transfer_id: string }[]>`
    INSERT INTO app.account_movements (tenant_id, account_id, session_id, kind, direction, currency,
                                       amount_minor, fx_rate_to_pyg, amount_pyg, concept,
                                       reverses_movement_id, transfer_id, occurred_at, created_at,
                                       created_by)
    VALUES (${input.tenantId}::uuid, ${input.accountId}::uuid, ${input.sessionId}::uuid,
            ${input.kind}, ${input.direction}, ${input.currency}, ${input.amountMinor},
            ${input.fxRateToPyg}::numeric, ${input.amountPyg}, ${input.concept},
            ${input.reversesMovementId}::uuid,
            COALESCE(${input.transferId}::uuid, gen_random_uuid()),
            ${input.occurredAt}, ${input.createdAt}, ${input.userId}::uuid)
    RETURNING transfer_id`;
  return rows[0]!.transfer_id;
}
