import type { AccountMovementDto, CreateEntryInput } from "@joda/contracts";
import { checkChosenCategory, planEntry, type AccountType, type Clock } from "@joda/domain";
import type { PrismaClient } from "@joda/db";
import { withIdempotentTx, type IdempotencyRequest } from "../../db/withIdempotentTx.js";
import { rejectingSqlStates } from "../../middleware/sqlRejection.js";
import { toTRPCError, appError } from "../../middleware/errorMapper.js";
import * as accountsRepo from "../accounts/repository.js";
import { toAccountMovement } from "../accounts/mappers.js";
import { findCategory } from "../categories/repository.js";
import { rejectCategory, stateOf as categoryState } from "../categories/service.js";
import * as repo from "./repository.js";
import {
  audit,
  CHANGED_MEANWHILE,
  CLOCK_SKEW,
  fail,
  openSessionLocked,
  OVERFLOW,
  rejectEntryError,
  stateOf,
  type EntriesContext,
} from "./shared.js";

// Gastos, retiros e ingresos manuales — WP-T05 (docs/domain-rules.md RN-TES-10).
//
// Leer, decidir, escribir: el repositorio lee la cuenta, su saldo proyectado y la categoría, `@joda/domain`
// decide y el repositorio inserta UN movimiento en la misma transacción (con su auditoría). Nadie
// escribe el saldo: lo proyecta la base.
//
// CONCURRENCIA. Orden de bloqueo único: la sesión de caja (si la cuenta es la caja) y después la
// cuenta y su saldo, que toma la guarda del movimiento. NO se bloquea la cuenta a mano: lo pide la
// política de UPDATE, que es del dueño, y el encargado registra egresos; la única decisión que
// depende de un saldo es la de la caja y se toma con la sesión bloqueada (como las transferencias).
//
// Sin asientos ni eventos de posteo: contabilizar es de WP-H01. La corrección de un egreso es su
// inverso (`accounting.accounts.reverseMovement`, del dueño).

export type { EntriesContext } from "./shared.js";

export interface EntriesServiceDeps {
  readonly clock: Clock;
}

/** RN-TES-10 · registrar un gasto, un retiro personal, una devolución personal o un ingreso manual. */
export async function createEntry(
  db: PrismaClient,
  ctx: EntriesContext,
  input: CreateEntryInput,
  deps: EntriesServiceDeps,
  idempotency: IdempotencyRequest | null,
): Promise<AccountMovementDto> {
  const { result } = await withIdempotentTx(db, ctx, idempotency, async (tx) => {
    // La cuenta y la categoría vienen del cliente: se leen bajo RLS antes de usarlas (api.md,
    // «Verificación de pertenencia»).
    const first = await accountsRepo.findAccount(tx, ctx.tenantId, input.accountId);
    if (first === null) {
      fail("VALIDATION_ACCOUNT_NOT_FOUND", 400, "La cuenta elegida no existe.");
    }
    const category = await findCategory(tx, ctx.tenantId, input.categoryId);
    if (category === null) {
      fail("VALIDATION_CATEGORY_NOT_FOUND", 400, "La categoría elegida no existe.");
    }
    const chosen = checkChosenCategory(categoryState(category), input.direction);
    if (!chosen.ok) rejectCategory(chosen.error);

    // Si es la caja: primero la sesión, después el saldo que decide.
    const openSessionId = first.is_cashbox ? await openSessionLocked(tx, ctx.tenantId) : null;
    const row = first.is_cashbox
      ? ((await accountsRepo.findAccount(tx, ctx.tenantId, input.accountId)) ?? first)
      : first;

    const now = deps.clock.now();
    const planned = planEntry({
      account: stateOf(row),
      direction: input.direction,
      amountMinor: BigInt(input.amountMinor),
      fxRateToPyg: input.fxRateToPyg ?? null,
      openSessionId,
      occurredAtMs: input.occurredAt === undefined ? null : Date.parse(input.occurredAt),
      nowMs: now.getTime(),
    });
    if (!planned.ok) rejectEntryError(planned.error);
    const { movement } = planned.value;

    const id = await rejectingSqlStates(
      () =>
        repo.insertEntry(tx, {
          tenantId: ctx.tenantId,
          userId: ctx.userId,
          accountId: input.accountId,
          sessionId: planned.value.sessionId,
          direction: movement.direction,
          currency: movement.amount.currency,
          amountMinor: movement.amount.minor,
          fxRateToPyg: movement.fxRateToPyg,
          amountPyg: movement.amountPyg.minor,
          concept: input.concept,
          categoryId: input.categoryId,
          reference: input.reference ?? null,
          occurredAt: new Date(planned.value.occurredAtMs),
          createdAt: now,
        }),
      [OVERFLOW, CLOCK_SKEW, CHANGED_MEANWHILE],
    );
    await audit(tx, ctx, "accounting.entries.create", "account_movements", id, {
      accountId: input.accountId,
      direction: input.direction,
      categoryId: input.categoryId,
      amountMinor: input.amountMinor,
      fxRateToPyg: movement.fxRateToPyg,
      amountPyg: movement.amountPyg.minor.toString(),
      concept: input.concept,
      reference: input.reference ?? null,
      occurredAt: new Date(planned.value.occurredAtMs).toISOString(),
    });
    const created = await accountsRepo.findMovementWithCategory(tx, ctx.tenantId, id);
    if (created === null) throw toTRPCError(appError("NOT_FOUND", 404, "No encontrado."));
    return {
      result: toAccountMovement(created, row.account_type as AccountType, undefined),
      statusCode: 200,
    };
  });
  return result;
}
