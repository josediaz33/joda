import {
  DEFAULT_PAGE_SIZE,
  type AccountDto,
  type AccountOptionDto,
  type AdjustAccountInput,
  type CollectionFeeRateDto,
  type CreateAccountInput,
  type ListAccountMovementsInput,
  type ReverseAccountMovementInput,
  type SetCollectionFeeRateInput,
  type UpdateAccountInput,
} from "@joda/contracts";
import {
  checkAccountMovement,
  checkArchive,
  checkTypeChange,
  checkManualChange,
  COLLECTION_METHODS,
  effectiveFeeRateBp,
  decreasingDirection,
  defaultChartAccountCode,
  increasingDirection,
  isLiabilityAccount,
  Money,
  planReversal,
  prepareCashMovement,
  type AccountCurrency,
  type AccountError,
  type AccountMovementKind,
  type AccountState,
  type AccountType,
  type CashboxError,
  type CollectionMethod,
  type Clock,
} from "@joda/domain";
import type { PrismaClient } from "@joda/db";
import { recordAuditEntry } from "../../db/audit.js";
import { decodeCursor, encodeCursor } from "../../db/cursor.js";
import { withIdempotentTx, type IdempotencyRequest } from "../../db/withIdempotentTx.js";
import { withTenantTx, type TenantTx, type TenantTxContext } from "../../db/withTenantTx.js";
import { appError, hasSqlState, toTRPCError } from "../../middleware/errorMapper.js";
import { lockSession } from "../cashbox/repository.js";
import { sessionHasPermission } from "../sales/repository.js";
import { toAccount, toAccountMovement, toAccountOption } from "./mappers.js";
import * as repo from "./repository.js";

// Cuentas de dinero — WP-T01 (docs/domain-rules.md RN-TES-01…07).
//
// Leer, decidir, escribir: el repositorio lee la cuenta y su saldo proyectado, `@joda/domain`
// decide y el repositorio agrega un movimiento. Nadie escribe el saldo: lo proyecta la base.
//
// CONCURRENCIA. Se bloquea la cuenta (`FOR UPDATE`) antes de leer el saldo; anular un movimiento de
// caja toma antes la sesión. La base repite cada regla (guardas de 0057).
//
// Sin asientos ni eventos de posteo: contabilizar es de WP-H01.

export interface AccountsContext extends TenantTxContext {
  readonly auditMeta: {
    readonly ip: string | null;
    readonly userAgent: string | null;
    readonly requestId: string | null;
  };
}

export interface AccountsServiceDeps {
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

/** Traduce un fallo de negocio del dominio a su error de API. */
export function rejectWith(error: AccountError | CashboxError): never {
  switch (error.code) {
    case "ACCOUNT_ARCHIVED":
      return fail("CONFLICT_ACCOUNT_ARCHIVED", 409, "La cuenta está archivada: reactivala antes.");
    case "CASHBOX_ACCOUNT":
      return fail(
        "CONFLICT_CASHBOX_ACCOUNT",
        409,
        "Las cuentas de la caja se manejan desde la caja: no se ajustan, archivan ni cambian de tipo.",
      );
    case "ACCOUNT_NATURE_CHANGE":
      return fail(
        "CONFLICT_ACCOUNT_NATURE",
        409,
        "Una cuenta no pasa de tarjeta o deuda a otro tipo, ni al revés: creá una cuenta nueva.",
      );
    case "INSUFFICIENT_FUNDS":
      return fail(
        "CONFLICT_INSUFFICIENT_FUNDS",
        409,
        "El importe es mayor que el efectivo que hay en esa cuenta de la caja.",
        {
          balanceMinor: error.balance.minor.toString(),
          requestedMinor: error.requested.minor.toString(),
        },
      );
    case "ACCOUNT_HAS_BALANCE":
      return fail(
        "CONFLICT_ACCOUNT_HAS_BALANCE",
        409,
        "La cuenta tiene saldo: dejala en cero antes de archivarla.",
        { balanceMinor: error.balance.minor.toString() },
      );
    case "MOVEMENT_NOT_REVERSIBLE":
      return fail(
        "CONFLICT_MOVEMENT_NOT_REVERSIBLE",
        409,
        "Un movimiento inverso o una diferencia de arqueo no se anula.",
      );
    case "MOVEMENT_ALREADY_REVERSED":
      return fail("CONFLICT_MOVEMENT_ALREADY_REVERSED", 409, "Ese movimiento ya fue anulado.");
    case "CASH_SESSION_CLOSED":
      return fail(
        "CONFLICT_CASH_SESSION_CLOSED",
        409,
        "La caja de ese movimiento ya está cerrada: el arqueo ya absorbió la diferencia.",
      );
    case "FX_RATE_REQUIRED":
      return fail(
        "VALIDATION_FX_RATE_REQUIRED",
        400,
        "Un movimiento en dólares necesita el tipo de cambio.",
      );
    case "FX_RATE_NOT_ALLOWED":
      return fail(
        "VALIDATION_FX_RATE_NOT_ALLOWED",
        400,
        "Un movimiento en guaraníes no lleva tipo de cambio.",
      );
    // Los dos que siguen son de la caja y estas operaciones no los producen.
    case "INSUFFICIENT_CASH":
    case "OPENING_NOTE_REQUIRED":
    case "CLOSING_NOTE_REQUIRED":
      return fail("INTERNAL", 500, "Ocurrió un error interno. Intentá de nuevo en unos minutos.");
  }
}

function stateOf(row: repo.AccountRow): AccountState {
  return {
    type: row.account_type as AccountType,
    isCashbox: row.is_cashbox,
    archived: row.archived_at !== null,
    balance: Money.of(row.account_balances!.balance_minor, row.currency as AccountCurrency),
  };
}

async function audit(
  tx: TenantTx,
  ctx: AccountsContext,
  action: string,
  entityId: string,
  before: Record<string, string | boolean | null> | null,
  after: Record<string, string | boolean | null>,
) {
  await recordAuditEntry(tx, {
    tenantId: ctx.tenantId,
    actorId: ctx.userId,
    audience: ctx.audience,
    action,
    entity: "financial_accounts",
    entityId,
    before,
    after,
    ip: ctx.auditMeta.ip,
    userAgent: ctx.auditMeta.userAgent,
    requestId: ctx.auditMeta.requestId,
  });
}

async function toDtos(
  tx: TenantTx,
  tenantId: string,
  rows: readonly repo.AccountRow[],
): Promise<AccountDto[]> {
  const charts = await repo.findChartAccounts(tx, tenantId, [
    ...new Set(rows.map((row) => row.chart_account_id)),
  ]);
  const byId = new Map(charts.map((chart) => [chart.id, chart]));
  return rows.map((row) => toAccount(row, byId.get(row.chart_account_id)));
}

async function loadAccount(tx: TenantTx, tenantId: string, id: string): Promise<AccountDto> {
  const row = await repo.findAccount(tx, tenantId, id);
  if (!row) throw toTRPCError(NOT_FOUND);
  return (await toDtos(tx, tenantId, [row]))[0]!;
}

/** Bloquea la cuenta y la lee; 404 si no existe o no se ve. */
async function lockedAccount(tx: TenantTx, tenantId: string, id: string): Promise<repo.AccountRow> {
  if (!(await repo.lockAccount(tx, tenantId, id))) throw toTRPCError(NOT_FOUND);
  const row = await repo.findAccount(tx, tenantId, id);
  if (!row) throw toTRPCError(NOT_FOUND);
  return row;
}

/** La cuenta contable elegida, o la de por defecto del tipo, si corresponde a su naturaleza. */
async function chartAccountFor(
  tx: TenantTx,
  tenantId: string,
  type: AccountType,
  currency: AccountCurrency,
  chosenId: string | undefined,
): Promise<string> {
  const chart =
    chosenId === undefined
      ? await repo.findChartAccountByCode(tx, tenantId, defaultChartAccountCode(type, currency))
      : await repo.findChartAccountById(tx, tenantId, chosenId);
  const expected = isLiabilityAccount(type) ? "liability" : "asset";
  if (!chart || !chart.is_postable || !chart.is_active || chart.account_type !== expected) {
    fail(
      "VALIDATION_CHART_ACCOUNT",
      400,
      "Elegí una cuenta contable imputable y activa: de pasivo para tarjetas y deudas, de activo para las demás.",
    );
  }
  return chart.id;
}

/** El nombre es único por tenant (índice `financial_accounts_name`, sin distinguir mayúsculas). */
async function rejectingDuplicateName<T>(write: () => Promise<T>): Promise<T> {
  try {
    return await write();
  } catch (error) {
    if (!hasSqlState(error, "23505")) throw error;
    return fail("CONFLICT_ACCOUNT_NAME_TAKEN", 409, "Ya hay una cuenta con ese nombre.");
  }
}

export async function listAccounts(
  db: PrismaClient,
  ctx: TenantTxContext,
  input: { includeArchived?: boolean },
): Promise<{ items: AccountDto[] }> {
  return withTenantTx(db, ctx, async (tx) => {
    const rows = await repo.listAccounts(tx, ctx.tenantId, input.includeArchived ?? false);
    return { items: await toDtos(tx, ctx.tenantId, rows) };
  });
}

export async function getAccount(
  db: PrismaClient,
  ctx: TenantTxContext,
  id: string,
): Promise<AccountDto> {
  return withTenantTx(db, ctx, (tx) => loadAccount(tx, ctx.tenantId, id));
}

/** RN-TES-06 · lo que ve quien cobra: las cuentas, sin saldos. */
export async function listAccountOptions(
  db: PrismaClient,
  ctx: TenantTxContext,
): Promise<{ items: AccountOptionDto[] }> {
  return withTenantTx(db, ctx, async (tx) => ({
    items: (await repo.listCollectionAccounts(tx)).map(toAccountOption),
  }));
}

/** El extracto, lo más reciente primero. */
export async function listAccountMovements(
  db: PrismaClient,
  ctx: TenantTxContext,
  input: ListAccountMovementsInput,
) {
  const limit = input.limit ?? DEFAULT_PAGE_SIZE;
  const cursor = input.cursor === undefined ? undefined : decodeCursor(input.cursor);
  if (cursor === null) {
    fail("VALIDATION_INVALID_CURSOR", 400, "El cursor de paginación no es válido.");
  }
  return withTenantTx(db, ctx, async (tx) => {
    const account = await repo.findAccount(tx, ctx.tenantId, input.accountId);
    if (!account) throw toTRPCError(NOT_FOUND);
    const rows = await repo.listMovements(tx, {
      tenantId: ctx.tenantId,
      accountId: input.accountId,
      limit,
      ...(input.from !== undefined && { from: new Date(input.from) }),
      ...(input.to !== undefined && { to: new Date(input.to) }),
      ...(input.categoryId !== undefined && { categoryId: input.categoryId }),
      ...(input.saleOrderId !== undefined && { saleOrderId: input.saleOrderId }),
      ...(input.depositId !== undefined && { depositId: input.depositId }),
      ...(input.purchaseOrderId !== undefined && { purchaseOrderId: input.purchaseOrderId }),
      ...(cursor !== undefined && { cursor }),
    });
    const selected = rows.slice(0, limit);
    const reversals = await repo.findReversals(
      tx,
      ctx.tenantId,
      selected.map((row) => row.id),
    );
    const reversedBy = new Map(reversals.map((r) => [r.reverses_movement_id, r.id]));
    return {
      items: selected.map((row) =>
        toAccountMovement(row, account.account_type as AccountType, reversedBy.get(row.id)),
      ),
      nextCursor: rows.length > limit ? encodeCursor(selected.at(-1)!.id) : null,
    };
  });
}

/** RN-TES-01 · crear una cuenta; su saldo inicial, si lo hay, es su primer movimiento. */
export async function createAccount(
  db: PrismaClient,
  ctx: AccountsContext,
  input: CreateAccountInput,
  deps: AccountsServiceDeps,
  idempotency: IdempotencyRequest | null,
): Promise<AccountDto> {
  const { result } = await withIdempotentTx(db, ctx, idempotency, async (tx) => {
    const chartAccountId = await chartAccountFor(
      tx,
      ctx.tenantId,
      input.type,
      input.currency,
      input.chartAccountId,
    );
    const opening =
      input.openingBalance === undefined
        ? null
        : prepareCashMovement({
            direction:
              input.openingBalance.change === "decrease"
                ? decreasingDirection(input.type)
                : increasingDirection(input.type),
            currency: input.currency,
            amountMinor: BigInt(input.openingBalance.amountMinor),
            fxRateToPyg: input.openingBalance.fxRateToPyg ?? null,
          });
    if (opening !== null && !opening.ok) rejectWith(opening.error);

    const now = deps.clock.now();
    const id = await rejectingDuplicateName(() =>
      repo.insertAccount(tx, {
        tenantId: ctx.tenantId,
        userId: ctx.userId,
        name: input.name,
        type: input.type,
        currency: input.currency,
        chartAccountId,
        createdAt: now,
      }),
    );
    if (opening !== null) {
      await repo.insertMovement(tx, {
        tenantId: ctx.tenantId,
        userId: ctx.userId,
        accountId: id,
        sessionId: null,
        kind: "opening_balance",
        direction: opening.value.direction,
        currency: input.currency,
        amountMinor: opening.value.amount.minor,
        fxRateToPyg: opening.value.fxRateToPyg,
        amountPyg: opening.value.amountPyg.minor,
        concept: "Saldo inicial",
        reversesMovementId: null,
        at: now,
      });
    }
    await audit(tx, ctx, "accounting.accounts.create", id, null, {
      name: input.name,
      type: input.type,
      currency: input.currency,
      chartAccountId,
      openingBalanceMinor: input.openingBalance?.amountMinor ?? null,
      openingBalanceChange: input.openingBalance?.change ?? null,
    });
    return { result: await loadAccount(tx, ctx.tenantId, id), statusCode: 200 };
  });
  return result;
}

export async function updateAccount(
  db: PrismaClient,
  ctx: AccountsContext,
  input: UpdateAccountInput,
  idempotency: IdempotencyRequest | null,
): Promise<AccountDto> {
  const { result } = await withIdempotentTx(db, ctx, idempotency, async (tx) => {
    const row = await lockedAccount(tx, ctx.tenantId, input.id);
    const previousType = row.account_type as AccountType;
    const currency = row.currency as AccountCurrency;
    const type = input.type ?? previousType;
    const allowed = checkTypeChange(stateOf(row), type);
    if (!allowed.ok) rejectWith(allowed.error);
    let chartAccountId = row.chart_account_id;
    if (input.chartAccountId !== undefined && input.chartAccountId !== row.chart_account_id) {
      chartAccountId = await chartAccountFor(
        tx,
        ctx.tenantId,
        type,
        currency,
        input.chartAccountId,
      );
    } else if (input.chartAccountId === undefined && type !== previousType) {
      // Si tenía la cuenta contable por defecto de su tipo, pasa a la del tipo nuevo.
      const current = await repo.findChartAccountById(tx, ctx.tenantId, row.chart_account_id);
      if (current?.code === defaultChartAccountCode(previousType, currency)) {
        chartAccountId = await chartAccountFor(tx, ctx.tenantId, type, currency, undefined);
      }
    }
    const name = input.name ?? row.name;
    await rejectingDuplicateName(() =>
      repo.updateAccount(tx, { tenantId: ctx.tenantId, id: input.id, name, type, chartAccountId }),
    );
    await audit(
      tx,
      ctx,
      "accounting.accounts.update",
      input.id,
      { name: row.name, type: previousType, chartAccountId: row.chart_account_id },
      { name, type, chartAccountId },
    );
    return { result: await loadAccount(tx, ctx.tenantId, input.id), statusCode: 200 };
  });
  return result;
}

/** RN-TES-07 · archivar o reactivar. Repetirlo no cambia nada. */
export async function setAccountArchived(
  db: PrismaClient,
  ctx: AccountsContext,
  input: { id: string; archived: boolean },
  deps: AccountsServiceDeps,
  idempotency: IdempotencyRequest | null,
): Promise<AccountDto> {
  const { result } = await withIdempotentTx(db, ctx, idempotency, async (tx) => {
    const row = await lockedAccount(tx, ctx.tenantId, input.id);
    if ((row.archived_at !== null) !== input.archived) {
      if (input.archived) {
        const allowed = checkArchive(stateOf(row));
        if (!allowed.ok) rejectWith(allowed.error);
      }
      await repo.setArchived(tx, {
        tenantId: ctx.tenantId,
        id: input.id,
        archivedAt: input.archived ? deps.clock.now() : null,
        archivedBy: input.archived ? ctx.userId : null,
      });
      await audit(
        tx,
        ctx,
        input.archived ? "accounting.accounts.archive" : "accounting.accounts.restore",
        input.id,
        { archived: !input.archived },
        { archived: input.archived },
      );
    }
    return { result: await loadAccount(tx, ctx.tenantId, input.id), statusCode: 200 };
  });
  return result;
}

/** RN-TES-02 · ajuste manual con motivo: un movimiento más, nunca un saldo escrito. */
export async function adjustAccount(
  db: PrismaClient,
  ctx: AccountsContext,
  input: AdjustAccountInput,
  deps: AccountsServiceDeps,
  idempotency: IdempotencyRequest | null,
): Promise<AccountDto> {
  const { result } = await withIdempotentTx(db, ctx, idempotency, async (tx) => {
    const row = await lockedAccount(tx, ctx.tenantId, input.accountId);
    const state = stateOf(row);
    const manual = checkManualChange(state);
    if (!manual.ok) rejectWith(manual.error);

    const direction =
      input.change === "increase"
        ? increasingDirection(state.type)
        : decreasingDirection(state.type);
    const prepared = prepareCashMovement({
      direction,
      currency: row.currency as AccountCurrency,
      amountMinor: BigInt(input.amountMinor),
      fxRateToPyg: input.fxRateToPyg ?? null,
    });
    if (!prepared.ok) rejectWith(prepared.error);
    const allowed = checkAccountMovement(state, direction, prepared.value.amount);
    if (!allowed.ok) rejectWith(allowed.error);

    await repo.insertMovement(tx, {
      tenantId: ctx.tenantId,
      userId: ctx.userId,
      accountId: input.accountId,
      sessionId: null,
      kind: "adjustment",
      direction,
      currency: row.currency,
      amountMinor: prepared.value.amount.minor,
      fxRateToPyg: prepared.value.fxRateToPyg,
      amountPyg: prepared.value.amountPyg.minor,
      concept: input.reason,
      reversesMovementId: null,
      at: deps.clock.now(),
    });
    await audit(tx, ctx, "accounting.accounts.adjust", input.accountId, null, {
      change: input.change,
      amountMinor: input.amountMinor,
      fxRateToPyg: prepared.value.fxRateToPyg,
      reason: input.reason,
    });
    return { result: await loadAccount(tx, ctx.tenantId, input.accountId), statusCode: 200 };
  });
  return result;
}

/** RN-TES-02 · anular un movimiento registrando su inverso, una sola vez. */
export async function reverseMovement(
  db: PrismaClient,
  ctx: AccountsContext,
  input: ReverseAccountMovementInput,
  deps: AccountsServiceDeps,
  idempotency: IdempotencyRequest | null,
): Promise<AccountDto> {
  const { result } = await withIdempotentTx(db, ctx, idempotency, async (tx) => {
    const original = await repo.findMovement(tx, ctx.tenantId, input.movementId);
    if (!original) throw toTRPCError(NOT_FOUND);
    // Una pata de transferencia no se anula sola: se anula la transferencia entera (RN-TES-09).
    if (original.transfer_id !== null) {
      fail(
        "CONFLICT_TRANSFER_LEG",
        409,
        "Ese movimiento es una pata de una transferencia: anulá la transferencia entera.",
        { transferId: original.transfer_id },
      );
    }
    // El movimiento de un pago a un proveedor se anula con su pago: anulado a mano, la orden seguiría
    // figurando como pagada (WP-T05, RN-TES-11).
    if (original.supplier_payment_id !== null) {
      fail(
        "CONFLICT_SUPPLIER_PAYMENT_MOVEMENT",
        409,
        "Ese movimiento es el de un pago a proveedor: anulá el pago desde la orden de compra.",
        { paymentId: original.supplier_payment_id },
      );
    }
    // Anular un movimiento de caja mueve la caja: pide además su permiso (la base lo vuelve a
    // comprobar). 403 y antes de escribir: quien llega acá ya ve el movimiento.
    if (
      original.session_id !== null &&
      !(await sessionHasPermission(tx, "accounting.cashbox:write"))
    ) {
      fail("FORBIDDEN_INSUFFICIENT_PERMISSION", 403, "No tenés permiso para escribir en la caja.");
    }
    // Orden de bloqueo: la sesión de caja, después la cuenta.
    const session =
      original.session_id === null
        ? null
        : await lockSession(tx, ctx.tenantId, original.session_id);
    const row = await lockedAccount(tx, ctx.tenantId, original.account_id);
    const reversals = await repo.findReversals(tx, ctx.tenantId, [original.id]);

    const planned = planReversal(
      stateOf(row),
      {
        kind: original.kind as AccountMovementKind,
        direction: original.direction === "out" ? "out" : "in",
        amount: Money.of(original.amount_minor, original.currency as AccountCurrency),
        fxRateToPyg: original.fx_rate_to_pyg.toString(),
        amountPyg: Money.pyg(original.amount_pyg),
        sessionId: original.session_id,
        reversed: reversals.length > 0,
      },
      session?.status === "open" ? original.session_id : null,
    );
    if (!planned.ok) rejectWith(planned.error);

    await repo.insertMovement(tx, {
      tenantId: ctx.tenantId,
      userId: ctx.userId,
      accountId: original.account_id,
      sessionId: original.session_id,
      kind: "reversal",
      direction: planned.value.direction,
      currency: original.currency,
      amountMinor: planned.value.amount.minor,
      fxRateToPyg: planned.value.fxRateToPyg,
      amountPyg: planned.value.amountPyg.minor,
      concept: input.reason,
      reversesMovementId: original.id,
      at: deps.clock.now(),
    });
    await audit(tx, ctx, "accounting.accounts.reverseMovement", original.account_id, null, {
      movementId: original.id,
      amountMinor: original.amount_minor.toString(),
      reason: input.reason,
    });
    return { result: await loadAccount(tx, ctx.tenantId, original.account_id), statusCode: 200 };
  });
  return result;
}

/**
 * RN-COB-04 · la comisión vigente de cada medio: la que el dueño configuró o, sin configurar, la del
 * v2 (tarjeta 3,3 %). La leen el dueño y el encargado (`accounting.account:read`).
 */
export async function listFeeRates(
  db: PrismaClient,
  ctx: TenantTxContext,
): Promise<{ items: CollectionFeeRateDto[] }> {
  return withTenantTx(db, ctx, async (tx) => {
    const configured = new Map(
      (await repo.listFeeRates(tx, ctx.tenantId)).map((row) => [row.method, row.rate_bp]),
    );
    return {
      items: COLLECTION_METHODS.map((method: CollectionMethod) => ({
        method,
        rateBp: effectiveFeeRateBp(method, configured.get(method) ?? null),
        isDefault: !configured.has(method),
      })),
    };
  });
}

/** RN-COB-04 · fija la comisión de un medio. Solo el dueño (`accounting.account:write`). */
export async function setFeeRate(
  db: PrismaClient,
  ctx: AccountsContext,
  input: SetCollectionFeeRateInput,
  deps: AccountsServiceDeps,
  idempotency: IdempotencyRequest | null,
): Promise<{ items: CollectionFeeRateDto[] }> {
  const { result } = await withIdempotentTx(db, ctx, idempotency, async (tx) => {
    const before = new Map(
      (await repo.listFeeRates(tx, ctx.tenantId)).map((row) => [row.method, row.rate_bp]),
    );
    await repo.upsertFeeRate(tx, {
      tenantId: ctx.tenantId,
      userId: ctx.userId,
      method: input.method,
      rateBp: input.rateBp,
      now: deps.clock.now(),
    });
    await recordAuditEntry(tx, {
      tenantId: ctx.tenantId,
      actorId: ctx.userId,
      audience: ctx.audience,
      action: "accounting.accounts.setFeeRate",
      entity: "collection_fee_rates",
      entityId: ctx.tenantId,
      before: { method: input.method, rateBp: before.get(input.method) ?? null },
      after: { method: input.method, rateBp: input.rateBp },
      ip: ctx.auditMeta.ip,
      userAgent: ctx.auditMeta.userAgent,
      requestId: ctx.auditMeta.requestId,
    });
    const configured = new Map(
      (await repo.listFeeRates(tx, ctx.tenantId)).map((row) => [row.method, row.rate_bp]),
    );
    return {
      result: {
        items: COLLECTION_METHODS.map((method: CollectionMethod) => ({
          method,
          rateBp: effectiveFeeRateBp(method, configured.get(method) ?? null),
          isDefault: !configured.has(method),
        })),
      },
      statusCode: 200,
    };
  });
  return result;
}
