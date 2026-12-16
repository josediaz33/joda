import type { CreateTransferInput, ReverseTransferInput, TransferDto } from "@joda/contracts";
import {
  Money,
  planTransfer,
  planTransferReversal,
  resolveTransferDate,
  type AccountCurrency,
  type AccountMovementKind,
  type AccountState,
  type AccountType,
  type Clock,
  type RecordedLeg,
  type TransferAccount,
  type TransferError,
} from "@joda/domain";
import type { PrismaClient } from "@joda/db";
import { recordAuditEntry } from "../../db/audit.js";
import { withIdempotentTx, type IdempotencyRequest } from "../../db/withIdempotentTx.js";
import { withTenantTx, type TenantTx, type TenantTxContext } from "../../db/withTenantTx.js";
import { appError, hasSqlState, toTRPCError } from "../../middleware/errorMapper.js";
import { rejectWith as rejectAccountError } from "../accounts/service.js";
import * as accountsRepo from "../accounts/repository.js";
import { findOpenSession, lockSession } from "../cashbox/repository.js";
import { sessionHasPermission } from "../sales/repository.js";
import { toTransfer } from "./mappers.js";
import * as repo from "./repository.js";

// Transferencias entre cuentas — WP-T03 (docs/domain-rules.md RN-TES-09).
//
// Leer, decidir, escribir: el repositorio lee las cuentas y su saldo proyectado, `@joda/domain`
// arma las dos patas y decide, y el repositorio las inserta en la misma transacción. Nadie escribe
// el saldo: lo proyecta la base. Que nunca quede una pata sola lo garantiza la base (disparador
// diferido de 0059), no esta capa.
//
// CONCURRENCIA. Orden de bloqueo único: la sesión de caja (si una cuenta es la caja) y después las
// cuentas en orden ASCENDENTE de id, que es el orden en que se insertan las patas: cada pata toma su
// cuenta y su saldo, así que dos transferencias cruzadas (A→B y B→A) no se interbloquean. La base
// exige ese orden de inserción. NO se bloquean las cuentas a mano (`FOR UPDATE`): lo pide la
// política de UPDATE, que es del dueño, y el encargado transfiere. No hace falta: la única decisión
// que depende de un saldo es la de la caja, y se toma con la sesión bloqueada (todo movimiento de la
// caja la toma antes); archivar y el saldo de las demás cuentas los serializa la propia base.
//
// Sin asientos ni eventos de posteo: contabilizar es de WP-H01.

export interface TransfersContext extends TenantTxContext {
  readonly auditMeta: {
    readonly ip: string | null;
    readonly userAgent: string | null;
    readonly requestId: string | null;
  };
}

export interface TransfersServiceDeps {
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

/**
 * El concepto por defecto de una pata. La pata de la caja no nombra la cuenta de enfrente: quien
 * lee la caja (`cashbox:read`) no necesariamente lee las cuentas (`account:read`), y el concepto
 * viaja en su extracto (decisión provisional, `docs/decisiones/WP-T03.md`).
 */
function defaultConcept(
  leg: { readonly direction: "in" | "out"; readonly sessionId: string | null },
  toName: string,
  fromName: string,
): string {
  if (leg.sessionId !== null) {
    return leg.direction === "out" ? "Transferencia enviada" : "Transferencia recibida";
  }
  return leg.direction === "out" ? `Transferencia a ${toName}` : `Transferencia desde ${fromName}`;
}

/** Un saldo o un snapshot que desborda un bigint (22003) es una entrada inválida, no un 500. */
async function rejectingOverflow<T>(write: () => Promise<T>): Promise<T> {
  try {
    return await write();
  } catch (error) {
    if (!hasSqlState(error, "22003")) throw error;
    return fail(
      "VALIDATION_TRANSFER_AMOUNT_TOO_LARGE",
      400,
      "El importe pasa el máximo que admite el saldo de una cuenta.",
    );
  }
}

/** Traduce un fallo de negocio del dominio a su error de API. */
function rejectWith(error: TransferError): never {
  switch (error.code) {
    case "SAME_ACCOUNT":
      return fail(
        "VALIDATION_TRANSFER_SAME_ACCOUNT",
        400,
        "El origen y el destino tienen que ser cuentas distintas.",
      );
    case "CASH_CLOSED":
      return fail(
        "CONFLICT_CASH_SESSION_CLOSED",
        409,
        "La caja está cerrada: abrila para transferir desde o hacia ella.",
      );
    case "DATE_IN_FUTURE":
      return fail(
        "VALIDATION_TRANSFER_DATE_IN_FUTURE",
        400,
        "La fecha de una transferencia no puede ser futura.",
      );
    case "AMOUNT_TOO_LARGE":
      return fail(
        "VALIDATION_TRANSFER_AMOUNT_TOO_LARGE",
        400,
        "El importe, convertido a guaraníes, pasa el máximo de una transferencia.",
      );
    case "CASH_DATE_NOT_ALLOWED":
      return fail(
        "VALIDATION_TRANSFER_CASH_DATE",
        400,
        "Una transferencia desde o hacia la caja ocurre en el momento: dejá la fecha vacía.",
      );
    default:
      return rejectAccountError(error);
  }
}

function stateOf(row: accountsRepo.AccountRow): AccountState {
  return {
    type: row.account_type as AccountType,
    isCashbox: row.is_cashbox,
    archived: row.archived_at !== null,
    balance: Money.of(row.account_balances!.balance_minor, row.currency as AccountCurrency),
  };
}

async function audit(
  tx: TenantTx,
  ctx: TransfersContext,
  action: string,
  transferId: string,
  after: Record<string, string | null>,
) {
  await recordAuditEntry(tx, {
    tenantId: ctx.tenantId,
    actorId: ctx.userId,
    audience: ctx.audience,
    action,
    entity: "account_movements",
    entityId: transferId,
    before: null,
    after,
    ip: ctx.auditMeta.ip,
    userAgent: ctx.auditMeta.userAgent,
    requestId: ctx.auditMeta.requestId,
  });
}

async function loadTransfer(tx: TenantTx, tenantId: string, id: string): Promise<TransferDto> {
  const legs = await repo.findLegs(tx, tenantId, id);
  if (legs.length !== 2) throw toTRPCError(NOT_FOUND);
  const reversals = await repo.findReversalLegs(
    tx,
    tenantId,
    legs.map((leg) => leg.id),
  );
  // Si esta transferencia es un inverso, sus patas anulan las de otra: de ahí sale cuál.
  const originals = await repo.findOriginalLegs(
    tx,
    tenantId,
    legs.flatMap((leg) => (leg.reverses_movement_id === null ? [] : [leg.reverses_movement_id])),
  );
  return toTransfer(legs, {
    reversesTransferId: originals[0]?.transfer_id ?? null,
    reversedByTransferId: reversals[0]?.transfer_id ?? null,
  });
}

/**
 * Si alguna cuenta es la caja: exige el permiso de caja (403, ya vio las cuentas) y toma la sesión
 * abierta `FOR UPDATE` ANTES que las cuentas. `null` si no hay sesión abierta.
 */
async function openSessionLocked(tx: TenantTx, tenantId: string): Promise<string | null> {
  if (!(await sessionHasPermission(tx, "accounting.cashbox:write"))) {
    fail("FORBIDDEN_INSUFFICIENT_PERMISSION", 403, "No tenés permiso para escribir en la caja.");
  }
  const open = await findOpenSession(tx, tenantId);
  if (open === null) return null;
  const locked = await lockSession(tx, tenantId, open.id);
  return locked?.status === "open" ? open.id : null;
}

export async function getTransfer(
  db: PrismaClient,
  ctx: TenantTxContext,
  id: string,
): Promise<TransferDto> {
  return withTenantTx(db, ctx, (tx) => loadTransfer(tx, ctx.tenantId, id));
}

/** RN-TES-09 · transferir: dos movimientos en una sola transacción, con el cambio si las monedas difieren. */
export async function createTransfer(
  db: PrismaClient,
  ctx: TransfersContext,
  input: CreateTransferInput,
  deps: TransfersServiceDeps,
  idempotency: IdempotencyRequest | null,
): Promise<TransferDto> {
  const { result } = await withIdempotentTx(db, ctx, idempotency, async (tx) => {
    // Las cuentas vienen del cliente: se leen bajo RLS antes de usarlas (api.md, «Verificación de
    // pertenencia»). Primero se toma la sesión de caja, si una es la caja, y después se lee su saldo.
    const first = await accountsRepo.findAccount(tx, ctx.tenantId, input.fromAccountId);
    const second = await accountsRepo.findAccount(tx, ctx.tenantId, input.toAccountId);
    if (first === null || second === null) {
      fail("VALIDATION_ACCOUNT_NOT_FOUND", 400, "Una de las cuentas elegidas no existe.");
    }
    const touchesCashbox = first.is_cashbox || second.is_cashbox;
    const openSessionId = touchesCashbox ? await openSessionLocked(tx, ctx.tenantId) : null;
    // El saldo se lee DESPUÉS de bloquear la sesión: así el que decide es el vigente.
    const locked = new Map<string, accountsRepo.AccountRow>(
      touchesCashbox
        ? await Promise.all(
            [input.fromAccountId, input.toAccountId].map(
              async (id) => [id, (await accountsRepo.findAccount(tx, ctx.tenantId, id))!] as const,
            ),
          )
        : [
            [input.fromAccountId, first],
            [input.toAccountId, second],
          ],
    );
    const account = (id: string): TransferAccount => ({ id, state: stateOf(locked.get(id)!) });
    const from = account(input.fromAccountId);
    const to = account(input.toAccountId);

    const now = deps.clock.now();
    const date = resolveTransferDate({
      occurredAtMs: input.occurredAt === undefined ? null : Date.parse(input.occurredAt),
      nowMs: now.getTime(),
      touchesCashbox,
    });
    if (!date.ok) rejectWith(date.error);
    const planned = planTransfer({
      from,
      to,
      amountMinor: BigInt(input.amountMinor),
      fxRateToPyg: input.fxRateToPyg ?? null,
      openSessionId,
    });
    if (!planned.ok) rejectWith(planned.error);

    const names = new Map([
      [from.id, locked.get(from.id)!.name],
      [to.id, locked.get(to.id)!.name],
    ]);
    let transferId: string | null = null;
    for (const leg of planned.value.legs) {
      transferId = await rejectingOverflow(() =>
        repo.insertLeg(tx, {
          tenantId: ctx.tenantId,
          userId: ctx.userId,
          transferId,
          accountId: leg.accountId,
          sessionId: leg.sessionId,
          kind: "transfer",
          direction: leg.direction,
          currency: leg.amount.currency,
          amountMinor: leg.amount.minor,
          fxRateToPyg: leg.fxRateToPyg,
          amountPyg: leg.amountPyg.minor,
          concept: input.concept ?? defaultConcept(leg, names.get(to.id)!, names.get(from.id)!),
          reversesMovementId: null,
          occurredAt: new Date(date.value),
          createdAt: now,
        }),
      );
    }
    const id = transferId!;
    await audit(tx, ctx, "accounting.transfers.create", id, {
      fromAccountId: input.fromAccountId,
      toAccountId: input.toAccountId,
      amountMinor: input.amountMinor,
      fxRateToPyg: input.fxRateToPyg ?? null,
      amountPyg: planned.value.legs[0].amountPyg.minor.toString(),
      concept: input.concept ?? null,
      occurredAt: new Date(date.value).toISOString(),
    });
    return { result: await loadTransfer(tx, ctx.tenantId, id), statusCode: 200 };
  });
  return result;
}

/** RN-TES-09 · anular una transferencia con la inversa: las dos patas juntas, una sola vez. */
export async function reverseTransfer(
  db: PrismaClient,
  ctx: TransfersContext,
  input: ReverseTransferInput,
  deps: TransfersServiceDeps,
  idempotency: IdempotencyRequest | null,
): Promise<TransferDto> {
  const { result } = await withIdempotentTx(db, ctx, idempotency, async (tx) => {
    const originals = await repo.findLegs(tx, ctx.tenantId, input.transferId);
    if (originals.length !== 2) throw toTRPCError(NOT_FOUND);
    const touchesCashbox = originals.some((leg) => leg.session_id !== null);
    // Orden de bloqueo: la sesión de caja de la transferencia, después las cuentas por id ascendente.
    const sessionId = originals.find((leg) => leg.session_id !== null)?.session_id ?? null;
    let openSessionId: string | null = null;
    if (touchesCashbox) {
      if (!(await sessionHasPermission(tx, "accounting.cashbox:write"))) {
        fail(
          "FORBIDDEN_INSUFFICIENT_PERMISSION",
          403,
          "No tenés permiso para escribir en la caja.",
        );
      }
      const session = await lockSession(tx, ctx.tenantId, sessionId!);
      openSessionId = session?.status === "open" ? sessionId : null;
    }
    // Las cuentas se leen después de la sesión; las patas nuevas entran en orden ascendente.
    const locked = new Map<string, accountsRepo.AccountRow>();
    for (const leg of originals) {
      const row = await accountsRepo.findAccount(tx, ctx.tenantId, leg.account_id);
      if (row === null) throw toTRPCError(NOT_FOUND);
      locked.set(leg.account_id, row);
    }
    const reversed = await repo.findReversalLegs(
      tx,
      ctx.tenantId,
      originals.map((leg) => leg.id),
    );
    const recorded = originals.map((leg): RecordedLeg => ({
      id: leg.id,
      account: { id: leg.account_id, state: stateOf(locked.get(leg.account_id)!) },
      movement: {
        kind: leg.kind as AccountMovementKind,
        direction: leg.direction === "out" ? "out" : "in",
        amount: Money.of(leg.amount_minor, leg.currency as AccountCurrency),
        fxRateToPyg: leg.fx_rate_to_pyg.toString(),
        amountPyg: Money.pyg(leg.amount_pyg),
        sessionId: leg.session_id,
        reversed: reversed.some((r) => r.reverses_movement_id === leg.id),
      },
    })) as [RecordedLeg, RecordedLeg];
    const planned = planTransferReversal(recorded, openSessionId);
    if (!planned.ok) rejectAccountError(planned.error);

    const now = deps.clock.now();
    let transferId: string | null = null;
    try {
      for (const leg of planned.value.legs) {
        transferId = await rejectingOverflow(() =>
          repo.insertLeg(tx, {
            tenantId: ctx.tenantId,
            userId: ctx.userId,
            transferId,
            accountId: leg.accountId,
            sessionId: leg.sessionId,
            kind: "reversal",
            direction: leg.direction,
            currency: leg.amount.currency,
            amountMinor: leg.amount.minor,
            fxRateToPyg: leg.fxRateToPyg,
            amountPyg: leg.amountPyg.minor,
            concept: input.reason,
            reversesMovementId: leg.reversesMovementId,
            occurredAt: now,
            createdAt: now,
          }),
        );
      }
    } catch (error) {
      // Dos anulaciones simultáneas: la segunda choca con el índice único del inverso.
      if (!hasSqlState(error, "23505")) throw error;
      return fail("CONFLICT_MOVEMENT_ALREADY_REVERSED", 409, "Esa transferencia ya fue anulada.");
    }
    const id = transferId!;
    await audit(tx, ctx, "accounting.transfers.reverse", id, {
      reversesTransferId: input.transferId,
      amountPyg: planned.value.legs[0].amountPyg.minor.toString(),
      reason: input.reason,
    });
    return { result: await loadTransfer(tx, ctx.tenantId, id), statusCode: 200 };
  });
  return result;
}
