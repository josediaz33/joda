import type { Prisma } from "@joda/db";
import type { TenantTx } from "../../db/withTenantTx.js";

// Caja y arqueo (WP-C22, `0054_cash_sessions.sql`). Los movimientos de la caja son filas del ledger
// de dinero (`account_movements`, WP-T01): no hay un libro propio de la caja. Las filas de
// diferencia (`cash_opening`, `cash_count`) las escribe la base y no son movimientos de la sesión.
// Cada acceso conserva el predicado `tenant_id`
// (api.md, «Verificación de pertenencia»). Las escrituras van con SQL crudo parametrizado: así el
// SQLSTATE de una guarda de la base llega estructurado al mapeador (docs/api-conventions.md §4.4) y
// la apertura puede usar `ON CONFLICT` contra el índice único parcial de la sesión abierta.

export type CashSessionRow = Prisma.cash_sessionsGetPayload<object>;
export type CashMovementRow = Prisma.account_movementsGetPayload<{
  include: { movement_categories: { select: { id: true; name: true; system_code: true } } };
}>;
export type CashSessionSummaryRow = Prisma.cash_sessionsGetPayload<{
  include: { _count: { select: { account_movements: true } } };
}>;

/** Lo registrado en la sesión: sin las filas de diferencia del arqueo. */
const SESSION_MOVEMENTS = { kind: { notIn: ["cash_opening", "cash_count"] } };

export const findOpenSession = (tx: TenantTx, tenantId: string) =>
  tx.cash_sessions.findFirst({ where: { tenant_id: tenantId, status: "open" } });

export const findSession = (tx: TenantTx, tenantId: string, id: string) =>
  tx.cash_sessions.findFirst({ where: { id, tenant_id: tenantId } });

export const listSessions = (
  tx: TenantTx,
  input: { tenantId: string; cursor?: string; limit: number },
): Promise<CashSessionSummaryRow[]> =>
  tx.cash_sessions.findMany({
    where: { tenant_id: input.tenantId },
    orderBy: [{ opened_at: "desc" }, { id: "desc" }],
    ...(input.cursor && { cursor: { id: input.cursor }, skip: 1 }),
    take: input.limit + 1,
    include: { _count: { select: { account_movements: { where: SESSION_MOVEMENTS } } } },
  });

export const listMovements = (tx: TenantTx, tenantId: string, sessionId: string) =>
  tx.account_movements.findMany({
    where: { tenant_id: tenantId, session_id: sessionId, ...SESSION_MOVEMENTS },
    orderBy: [{ created_at: "asc" }, { id: "asc" }],
    include: { movement_categories: { select: { id: true, name: true, system_code: true } } },
  });

/**
 * El efectivo que dicen los libros, por moneda: Σ de los movimientos de las sesiones, que son los
 * únicos de las cuentas de caja. Se lee con el permiso de caja, sin leer saldos de cuentas.
 */
export async function cashOnBooks(
  tx: TenantTx,
  tenantId: string,
): Promise<{ pyg: bigint; usdMinor: bigint }> {
  const rows = await tx.$queryRaw<{ currency: string; total: bigint }[]>`
    SELECT currency::text AS currency,
           sum(CASE direction WHEN 'in' THEN amount_minor ELSE -amount_minor END)::bigint AS total
      FROM app.account_movements
     WHERE tenant_id = ${tenantId}::uuid AND session_id IS NOT NULL
     GROUP BY currency`;
  const total = (currency: string) => rows.find((r) => r.currency === currency)?.total ?? 0n;
  return { pyg: total("PYG"), usdMinor: total("USD") };
}

/**
 * Bloquea la sesión (`FOR UPDATE`) y devuelve su estado, o `null` si no hay fila visible. Es lo
 * primero que toman registrar un movimiento y cerrar: dos salidas concurrentes no leen el mismo
 * efectivo, y un cierre no calcula el esperado con un movimiento a medio entrar (el disparador
 * `trg_account_movement_guard` re-toma el mismo bloqueo). Orden único: la sesión, y nada más.
 */
export async function lockSession(
  tx: TenantTx,
  tenantId: string,
  id: string,
): Promise<{ status: string } | null> {
  const rows = await tx.$queryRaw<{ status: string }[]>`
    SELECT status FROM app.cash_sessions
     WHERE id = ${id}::uuid AND tenant_id = ${tenantId}::uuid FOR UPDATE`;
  return rows[0] ?? null;
}

/**
 * Abre la sesión si no hay otra abierta en el tenant. Dos aperturas concurrentes chocan contra el
 * índice único parcial `cash_sessions_one_open`: la segunda espera a la primera y, con
 * `DO NOTHING`, no inserta. Devuelve el id nuevo, o `null` si ya había una abierta.
 */
export async function insertOpenSession(
  tx: TenantTx,
  input: {
    tenantId: string;
    userId: string;
    openingPyg: bigint;
    openingUsdMinor: bigint;
    note: string | null;
    fxRateToPyg: string | null;
    openedAt: Date;
  },
): Promise<string | null> {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    INSERT INTO app.cash_sessions (tenant_id, opening_pyg, opening_usd_minor, opening_note,
                                   opening_fx_rate_to_pyg, opened_at, opened_by)
    VALUES (${input.tenantId}::uuid, ${input.openingPyg}, ${input.openingUsdMinor}, ${input.note},
            ${input.fxRateToPyg}::numeric, ${input.openedAt}, ${input.userId}::uuid)
    ON CONFLICT (tenant_id) WHERE status = 'open' DO NOTHING
    RETURNING id`;
  return rows[0]?.id ?? null;
}

export async function insertMovement(
  tx: TenantTx,
  input: {
    tenantId: string;
    userId: string;
    sessionId: string;
    direction: "in" | "out";
    currency: "PYG" | "USD";
    amountMinor: bigint;
    fxRateToPyg: string;
    amountPyg: bigint;
    concept: string;
    /** `null`: la base pone «Otro ingreso» u «Otro egreso» (RN-TES-08). */
    categoryId: string | null;
    createdAt: Date;
  },
): Promise<void> {
  // Sin `account_id`: la base pone la cuenta de caja de la moneda del movimiento.
  await tx.$executeRaw`
    INSERT INTO app.account_movements (tenant_id, session_id, direction, currency, amount_minor,
                                       fx_rate_to_pyg, amount_pyg, concept, category_id,
                                       occurred_at, created_at, created_by)
    VALUES (${input.tenantId}::uuid, ${input.sessionId}::uuid, ${input.direction},
            ${input.currency}, ${input.amountMinor}, ${input.fxRateToPyg}::numeric,
            ${input.amountPyg}, ${input.concept}, ${input.categoryId}::uuid, ${input.createdAt},
            ${input.createdAt}, ${input.userId}::uuid)`;
}

/**
 * Cierra la sesión con el arqueo y devuelve las filas que cambió. La base vuelve a comprobar el
 * esperado (`trg_cash_session_guard`); cero filas es que RLS no dejó escribir (quien lee y no escribe).
 */
export async function closeSession(
  tx: TenantTx,
  input: {
    tenantId: string;
    userId: string;
    id: string;
    closedAt: Date;
    expectedPyg: bigint;
    expectedUsdMinor: bigint;
    countedPyg: bigint;
    countedUsdMinor: bigint;
    note: string | null;
    fxRateToPyg: string | null;
  },
): Promise<number> {
  return tx.$executeRaw`
    UPDATE app.cash_sessions
       SET status = 'closed', closed_at = ${input.closedAt}, closed_by = ${input.userId}::uuid,
           expected_pyg = ${input.expectedPyg}, expected_usd_minor = ${input.expectedUsdMinor},
           counted_pyg = ${input.countedPyg}, counted_usd_minor = ${input.countedUsdMinor},
           closing_note = ${input.note},
           closing_fx_rate_to_pyg = ${input.fxRateToPyg}::numeric
     WHERE id = ${input.id}::uuid AND tenant_id = ${input.tenantId}::uuid AND status = 'open'`;
}
