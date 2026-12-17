import type { TenantTx } from "../../db/withTenantTx.js";

// Gastos, retiros e ingresos manuales (WP-T05, `0061_expenses_supplier_payments.sql`). Un egreso es
// una fila de `account_movements` (`kind = 'regular'`, con categoría, sin `transfer_id`, `payment_id`
// ni `supplier_payment_id`). Las escrituras van con SQL crudo parametrizado: así el SQLSTATE de una
// guarda llega estructurado al mapeador. Cada acceso conserva el predicado `tenant_id`.

/** Inserta el movimiento y devuelve su id. La cuenta de la caja lleva su sesión; las demás, no. */
export async function insertEntry(
  tx: TenantTx,
  input: {
    tenantId: string;
    userId: string;
    accountId: string;
    sessionId: string | null;
    direction: "in" | "out";
    currency: string;
    amountMinor: bigint;
    fxRateToPyg: string;
    amountPyg: bigint;
    concept: string;
    categoryId: string;
    reference: string | null;
    occurredAt: Date;
    createdAt: Date;
  },
): Promise<string> {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    INSERT INTO app.account_movements (tenant_id, account_id, session_id, kind, direction, currency,
                                       amount_minor, fx_rate_to_pyg, amount_pyg, concept,
                                       category_id, reference, occurred_at, created_at, created_by)
    VALUES (${input.tenantId}::uuid, ${input.accountId}::uuid, ${input.sessionId}::uuid,
            'regular', ${input.direction}, ${input.currency}, ${input.amountMinor},
            ${input.fxRateToPyg}::numeric, ${input.amountPyg}, ${input.concept},
            ${input.categoryId}::uuid, ${input.reference}, ${input.occurredAt}, ${input.createdAt},
            ${input.userId}::uuid)
    RETURNING id`;
  return rows[0]!.id;
}
