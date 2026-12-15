import {
  DEFAULT_PAGE_SIZE,
  type CashSessionDto,
  type CloseCashSessionInput,
  type OpenCashSessionInput,
  type RecordCashMovementInput,
} from "@joda/contracts";
import {
  checkCashMovement,
  checkChosenCategory,
  closeCashSession,
  expectedCash,
  Money,
  openCashSession,
  prepareCashMovement,
  type CashboxError,
  type CashMovement,
  type CashSessionStatus,
  type CashTotals,
  type Clock,
} from "@joda/domain";
import type { PrismaClient } from "@joda/db";
import { recordAuditEntry } from "../../db/audit.js";
import { decodeCursor, encodeCursor } from "../../db/cursor.js";
import { withIdempotentTx, type IdempotencyRequest } from "../../db/withIdempotentTx.js";
import { withTenantTx, type TenantTx, type TenantTxContext } from "../../db/withTenantTx.js";
import { appError, toTRPCError } from "../../middleware/errorMapper.js";
import { findCategory } from "../categories/repository.js";
import { rejectCategory, stateOf as categoryState } from "../categories/service.js";
import { toCashSession, toCashSessionSummary } from "./mappers.js";
import * as repo from "./repository.js";

// Caja y arqueo — WP-C22 (RF-CTB-02; docs/domain-rules.md RN-CAJ-01…05).
//
// Leer, decidir, escribir: el repositorio lee la sesión y sus movimientos, `@joda/domain` calcula
// el esperado y decide, y el repositorio escribe. El esperado nunca se guarda mientras la sesión
// está abierta: se deriva cada vez de los movimientos, que solo se agregan. Al cerrar se escribe
// el del arqueo, y la base lo vuelve a sumar (`trg_cash_session_guard`).
//
// Sin asientos ni eventos de posteo: contabilizar la caja es de WP-H01.
//
// CONCURRENCIA. Abrir: el índice único parcial de la sesión abierta (`ON CONFLICT DO NOTHING`).
// Registrar y cerrar: la sesión `FOR UPDATE` antes de leer sus movimientos; es la única fila que
// toman, así que no hay orden que respetar con otras.

export interface CashboxContext extends TenantTxContext {
  readonly auditMeta: {
    readonly ip: string | null;
    readonly userAgent: string | null;
    readonly requestId: string | null;
  };
}

/** El reloj entra por parámetro: `opened_at`, `created_at` y `closed_at` no leen la hora de la máquina. */
export interface CashboxServiceDeps {
  readonly clock: Clock;
}

const NOT_FOUND = appError("NOT_FOUND", 404, "No encontrado.");

function fail(
  code: string,
  status: number,
  message: string,
  details?: Record<string, unknown>,
): never {
  throw toTRPCError(appError(code, status, message, details));
}

function cursorId(cursor: string | undefined): string | undefined {
  if (!cursor) return undefined;
  const id = decodeCursor(cursor);
  if (!id) fail("VALIDATION_INVALID_CURSOR", 400, "El cursor de paginación no es válido.");
  return id;
}

const pygOrUsd = (currency: string): "PYG" | "USD" => (currency === "USD" ? "USD" : "PYG");

function toDomainMovements(rows: readonly repo.CashMovementRow[]): CashMovement[] {
  return rows.map((row) => ({
    direction: row.direction === "out" ? "out" : "in",
    amount: Money.of(row.amount_minor, pygOrUsd(row.currency)),
  }));
}

function opening(row: repo.CashSessionRow): CashTotals {
  return { PYG: Money.pyg(row.opening_pyg), USD: Money.of(row.opening_usd_minor, "USD") };
}

/** Traduce un fallo de negocio del dominio a su error de API. */
function rejectWith(error: CashboxError): never {
  switch (error.code) {
    case "CASH_SESSION_CLOSED":
      return fail(
        "CONFLICT_CASH_SESSION_CLOSED",
        409,
        "La caja ya está cerrada: abrí una nueva para seguir registrando.",
      );
    case "FX_RATE_REQUIRED":
      return fail(
        "VALIDATION_FX_RATE_REQUIRED",
        400,
        "Falta el tipo de cambio: los importes y las diferencias en dólares lo necesitan.",
      );
    case "FX_RATE_NOT_ALLOWED":
      return fail(
        "VALIDATION_FX_RATE_NOT_ALLOWED",
        400,
        "El tipo de cambio sobra: solo va con un importe o una diferencia en dólares.",
      );
    case "INSUFFICIENT_CASH":
      return fail(
        "CONFLICT_INSUFFICIENT_CASH",
        409,
        "La salida es mayor que el efectivo que hay en la caja en esa moneda.",
        {
          currency: error.currency,
          availableMinor: error.available.minor.toString(),
          requestedMinor: error.requested.minor.toString(),
        },
      );
    case "OPENING_NOTE_REQUIRED":
      return fail(
        "VALIDATION_CASH_OPENING_NOTE_REQUIRED",
        400,
        "El fondo no coincide con lo que dejó la caja: explicá la diferencia en la nota.",
        {
          differencePyg: error.differences.PYG.minor.toString(),
          differenceUsdMinor: error.differences.USD.minor.toString(),
        },
      );
    case "CLOSING_NOTE_REQUIRED":
      return fail(
        "VALIDATION_CASH_CLOSING_NOTE_REQUIRED",
        400,
        "El arqueo no cuadra: explicá la diferencia en la nota para cerrar la caja.",
        {
          differencePyg: error.differences.PYG.minor.toString(),
          differenceUsdMinor: error.differences.USD.minor.toString(),
        },
      );
  }
}

async function audit(
  tx: TenantTx,
  ctx: CashboxContext,
  action: string,
  entityId: string,
  after: Record<string, string | number | boolean | null>,
) {
  await recordAuditEntry(tx, {
    tenantId: ctx.tenantId,
    actorId: ctx.userId,
    audience: ctx.audience,
    action,
    entity: "cash_sessions",
    entityId,
    before: null,
    after,
    ip: ctx.auditMeta.ip,
    userAgent: ctx.auditMeta.userAgent,
    requestId: ctx.auditMeta.requestId,
  });
}

/** La sesión con sus movimientos y el esperado de ahora. */
async function loadSession(
  tx: TenantTx,
  tenantId: string,
  row: repo.CashSessionRow,
): Promise<CashSessionDto> {
  const movements = await repo.listMovements(tx, tenantId, row.id);
  return toCashSession(row, movements, expectedCash(opening(row), toDomainMovements(movements)));
}

export async function getCurrentSession(
  db: PrismaClient,
  ctx: TenantTxContext,
): Promise<{ session: CashSessionDto | null; bookCash: { pyg: string; usdMinor: string } }> {
  return withTenantTx(db, ctx, async (tx) => {
    const row = await repo.findOpenSession(tx, ctx.tenantId);
    const onBooks = await repo.cashOnBooks(tx, ctx.tenantId);
    return {
      session: row === null ? null : await loadSession(tx, ctx.tenantId, row),
      bookCash: { pyg: onBooks.pyg.toString(), usdMinor: onBooks.usdMinor.toString() },
    };
  });
}

export async function getSession(
  db: PrismaClient,
  ctx: TenantTxContext,
  id: string,
): Promise<CashSessionDto> {
  return withTenantTx(db, ctx, async (tx) => {
    const row = await repo.findSession(tx, ctx.tenantId, id);
    if (!row) throw toTRPCError(NOT_FOUND);
    return loadSession(tx, ctx.tenantId, row);
  });
}

/** El historial de sesiones, la más reciente primero. La abierta (a lo sumo una) trae su esperado de ahora. */
export async function listSessions(
  db: PrismaClient,
  ctx: TenantTxContext,
  input: { cursor?: string; limit?: number },
) {
  const limit = input.limit ?? DEFAULT_PAGE_SIZE;
  const cursor = cursorId(input.cursor);
  return withTenantTx(db, ctx, async (tx) => {
    const rows = await repo.listSessions(tx, {
      tenantId: ctx.tenantId,
      limit,
      ...(cursor !== undefined && { cursor }),
    });
    const selected = rows.slice(0, limit);
    const open = selected.find((row) => row.status === "open");
    const openExpected =
      open === undefined
        ? null
        : expectedCash(
            opening(open),
            toDomainMovements(await repo.listMovements(tx, ctx.tenantId, open.id)),
          );
    return {
      items: selected.map((row) =>
        toCashSessionSummary(
          row,
          row.id === open?.id && openExpected ? openExpected : opening(row),
        ),
      ),
      nextCursor: rows.length > limit ? encodeCursor(selected.at(-1)!.id) : null,
    };
  });
}

function alreadyOpen(): never {
  return fail(
    "CONFLICT_CASH_SESSION_ALREADY_OPEN",
    409,
    "La caja ya está abierta: cerrala con el arqueo antes de abrir otra.",
  );
}

/** RN-CAJ-01 · abrir la caja con el fondo contado. Si ya hay una abierta en el tenant, 409. */
export async function openSession(
  db: PrismaClient,
  ctx: CashboxContext,
  input: OpenCashSessionInput,
  deps: CashboxServiceDeps,
  idempotency: IdempotencyRequest | null,
): Promise<CashSessionDto> {
  const { result } = await withIdempotentTx(db, ctx, idempotency, async (tx) => {
    // Antes de comparar el fondo: con una sesión abierta la respuesta es esa, no la diferencia.
    if ((await repo.findOpenSession(tx, ctx.tenantId)) !== null) alreadyOpen();
    const onBooks = await repo.cashOnBooks(tx, ctx.tenantId);
    const note = input.note ?? null;
    const fxRateToPyg = input.fxRateToPyg ?? null;
    const opened = openCashSession({
      onBooks: { PYG: Money.pyg(onBooks.pyg), USD: Money.of(onBooks.usdMinor, "USD") },
      opening: {
        PYG: Money.pyg(BigInt(input.openingPyg)),
        USD: Money.of(BigInt(input.openingUsdMinor), "USD"),
      },
      note,
      fxRateToPyg,
    });
    if (!opened.ok) rejectWith(opened.error);

    const id = await repo.insertOpenSession(tx, {
      tenantId: ctx.tenantId,
      userId: ctx.userId,
      openingPyg: BigInt(input.openingPyg),
      openingUsdMinor: BigInt(input.openingUsdMinor),
      note,
      fxRateToPyg,
      openedAt: deps.clock.now(),
    });
    if (id === null) alreadyOpen();
    await audit(tx, ctx, "accounting.cashbox.open", id, {
      openingPyg: input.openingPyg,
      openingUsdMinor: input.openingUsdMinor,
      differencePyg: opened.value.differences.PYG.minor.toString(),
      differenceUsdMinor: opened.value.differences.USD.minor.toString(),
      note,
      fxRateToPyg,
    });
    const row = await repo.findSession(tx, ctx.tenantId, id);
    return { result: await loadSession(tx, ctx.tenantId, row!), statusCode: 200 };
  });
  return result;
}

/** Bloquea la sesión y la lee; 404 si no existe o no se ve. */
async function lockedSession(tx: TenantTx, tenantId: string, id: string) {
  const locked = await repo.lockSession(tx, tenantId, id);
  if (locked === null) throw toTRPCError(NOT_FOUND);
  const row = await repo.findSession(tx, tenantId, id);
  if (row === null) throw toTRPCError(NOT_FOUND);
  const movements = await repo.listMovements(tx, tenantId, id);
  return {
    row,
    status: (row.status === "closed" ? "closed" : "open") as CashSessionStatus,
    expected: expectedCash(opening(row), toDomainMovements(movements)),
  };
}

/** RN-CAJ-02 y RN-CAJ-03 · registrar una entrada o salida de efectivo en la sesión abierta. */
export async function recordMovement(
  db: PrismaClient,
  ctx: CashboxContext,
  input: RecordCashMovementInput,
  deps: CashboxServiceDeps,
  idempotency: IdempotencyRequest | null,
): Promise<CashSessionDto> {
  const { result } = await withIdempotentTx(db, ctx, idempotency, async (tx) => {
    const session = await lockedSession(tx, ctx.tenantId, input.sessionId);
    const prepared = prepareCashMovement({
      direction: input.direction,
      currency: input.currency,
      amountMinor: BigInt(input.amountMinor),
      fxRateToPyg: input.fxRateToPyg ?? null,
    });
    if (!prepared.ok) rejectWith(prepared.error);
    const allowed = checkCashMovement(session.status, session.expected, prepared.value);
    if (!allowed.ok) rejectWith(allowed.error);

    // El id llega del cliente: se lee bajo RLS antes de usarlo (api.md, «Verificación de pertenencia»).
    // Sin categoría, la base pone «Otro ingreso» u «Otro egreso» (RN-TES-08).
    const categoryId = input.categoryId ?? null;
    if (categoryId !== null) {
      const category = await findCategory(tx, ctx.tenantId, categoryId);
      if (!category) {
        fail("VALIDATION_CATEGORY_NOT_FOUND", 400, "La categoría elegida no existe.");
      }
      const chosen = checkChosenCategory(categoryState(category), input.direction);
      if (!chosen.ok) rejectCategory(chosen.error);
    }

    await repo.insertMovement(tx, {
      tenantId: ctx.tenantId,
      userId: ctx.userId,
      sessionId: input.sessionId,
      direction: prepared.value.direction,
      currency: input.currency,
      amountMinor: prepared.value.amount.minor,
      fxRateToPyg: prepared.value.fxRateToPyg,
      amountPyg: prepared.value.amountPyg.minor,
      concept: input.concept,
      categoryId,
      createdAt: deps.clock.now(),
    });
    await audit(tx, ctx, "accounting.cashbox.movement", input.sessionId, {
      direction: input.direction,
      currency: input.currency,
      amountMinor: input.amountMinor,
      fxRateToPyg: prepared.value.fxRateToPyg,
      amountPyg: prepared.value.amountPyg.minor.toString(),
      concept: input.concept,
      categoryId,
    });
    return { result: await loadSession(tx, ctx.tenantId, session.row), statusCode: 200 };
  });
  return result;
}

/** RN-CAJ-04 · cerrar la caja con el arqueo: lo contado contra el esperado de los movimientos. */
export async function closeSession(
  db: PrismaClient,
  ctx: CashboxContext,
  input: CloseCashSessionInput,
  deps: CashboxServiceDeps,
  idempotency: IdempotencyRequest | null,
): Promise<CashSessionDto> {
  const { result } = await withIdempotentTx(db, ctx, idempotency, async (tx) => {
    const session = await lockedSession(tx, ctx.tenantId, input.sessionId);
    const note = input.note ?? null;
    const count = closeCashSession({
      status: session.status,
      expected: session.expected,
      counted: {
        PYG: Money.pyg(BigInt(input.countedPyg)),
        USD: Money.of(BigInt(input.countedUsdMinor), "USD"),
      },
      note,
      fxRateToPyg: input.fxRateToPyg ?? null,
    });
    if (!count.ok) rejectWith(count.error);

    const closedRows = await repo.closeSession(tx, {
      tenantId: ctx.tenantId,
      userId: ctx.userId,
      id: input.sessionId,
      closedAt: deps.clock.now(),
      expectedPyg: count.value.expected.PYG.minor,
      expectedUsdMinor: count.value.expected.USD.minor,
      countedPyg: count.value.counted.PYG.minor,
      countedUsdMinor: count.value.counted.USD.minor,
      note,
      fxRateToPyg: input.fxRateToPyg ?? null,
    });
    // Defensa en profundidad: el bloqueo `FOR UPDATE` de arriba ya exige la política de escritura, así
    // que quien no la tiene no llega acá (404). Si el UPDATE igual no cambió ninguna fila, no se
    // audita un cierre que no ocurrió: quien leyó la sesión sabe que existe, y es 403 (api-conventions §4.4).
    if (closedRows !== 1) {
      fail("FORBIDDEN_INSUFFICIENT_PERMISSION", 403, "No tenés permiso para cerrar la caja.");
    }
    await audit(tx, ctx, "accounting.cashbox.close", input.sessionId, {
      expectedPyg: count.value.expected.PYG.minor.toString(),
      expectedUsdMinor: count.value.expected.USD.minor.toString(),
      countedPyg: input.countedPyg,
      countedUsdMinor: input.countedUsdMinor,
      differencePyg: count.value.differences.PYG.minor.toString(),
      differenceUsdMinor: count.value.differences.USD.minor.toString(),
      note,
      fxRateToPyg: input.fxRateToPyg ?? null,
    });
    const closed = await repo.findSession(tx, ctx.tenantId, input.sessionId);
    return { result: await loadSession(tx, ctx.tenantId, closed!), statusCode: 200 };
  });
  return result;
}
