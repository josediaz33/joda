import type {
  CreateSupplierPaymentInput,
  OrderPaymentsDto,
  ReverseSupplierPaymentInput,
} from "@joda/contracts";
import {
  Money,
  planSupplierPayment,
  planSupplierPaymentReversal,
  type AccountCurrency,
  type AccountMovementKind,
  type Clock,
} from "@joda/domain";
import type { PrismaClient } from "@joda/db";
import { withIdempotentTx, type IdempotencyRequest } from "../../db/withIdempotentTx.js";
import { withTenantTx, type TenantTx, type TenantTxContext } from "../../db/withTenantTx.js";
import { appError, hasSqlState, toTRPCError } from "../../middleware/errorMapper.js";
import { rejectingSqlStates, type SqlRejection } from "../../middleware/sqlRejection.js";
import * as accountsRepo from "../accounts/repository.js";
import { rejectWith as rejectAccountError } from "../accounts/service.js";
import { lockSession } from "../cashbox/repository.js";
import { sessionHasPermission } from "../sales/repository.js";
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
} from "../entries/shared.js";
import { toOrderPayments } from "./mappers.js";
import * as repo from "./repository.js";

// Pagos a proveedor ligados a la orden de compra — WP-T05 (docs/domain-rules.md RN-TES-11).
//
// Leer, decidir, escribir: el repositorio lee la orden (lo que se debe y lo pagado, de la base), la
// cuenta y su saldo; `@joda/domain` decide; el repositorio inserta la fila del pago y su movimiento
// en la misma transacción. Que cada pago tenga su movimiento lo garantiza la base (disparador
// diferido de 0061), no esta capa.
//
// CONCURRENCIA. Orden de bloqueo único: la sesión de caja (si la cuenta es la caja), después la
// orden de compra (`FOR UPDATE`, la toma la guarda del pago: dos pagos de la misma orden se
// serializan y el segundo ve lo que pagó el primero) y por último la cuenta y su saldo (la guarda del
// movimiento). Dos pagos que juntos pasan lo que falta: el segundo recibe 409. Cerrar la caja con un
// pago en curso espera a la sesión; un pago que llega con la caja ya cerrada se rechaza.
//
// Sin asientos ni eventos de posteo: contabilizar el pago es de WP-H01.

export type { EntriesContext as SupplierPaymentsContext } from "../entries/shared.js";

export interface SupplierPaymentsServiceDeps {
  readonly clock: Clock;
}

const NOT_FOUND = appError("NOT_FOUND", 404, "No encontrado.");

/** Dos anulaciones simultáneas del mismo pago: la segunda choca con el índice único del inverso. */
const ALREADY_REVERSED: SqlRejection = {
  sqlState: "23505",
  code: "CONFLICT_MOVEMENT_ALREADY_REVERSED",
  status: 409,
  message: "Ese pago ya fue anulado.",
};

const WRITE_RULES = [OVERFLOW, CLOCK_SKEW, CHANGED_MEANWHILE, ALREADY_REVERSED] as const;

/**
 * Lo que se debe, lo pagado y lo que falta de una orden, con sus pagos. La función de la base pide
 * leer cuentas y leer la orden: quien no puede leer la orden (42501) la ve inexistente (404, como una
 * orden de otro tenant).
 */
async function loadOrderPayments(
  tx: TenantTx,
  tenantId: string,
  orderId: string,
): Promise<OrderPaymentsDto> {
  let balance: repo.OrderBalanceRow | null;
  try {
    balance = await repo.orderBalance(tx, orderId);
  } catch (error) {
    if (hasSqlState(error, "42501")) throw toTRPCError(NOT_FOUND);
    throw error;
  }
  if (balance === null) throw toTRPCError(NOT_FOUND);
  return toOrderPayments(orderId, balance, await repo.listPayments(tx, tenantId, orderId));
}

export async function getOrderPayments(
  db: PrismaClient,
  ctx: TenantTxContext,
  orderId: string,
): Promise<OrderPaymentsDto> {
  return withTenantTx(db, ctx, (tx) => loadOrderPayments(tx, ctx.tenantId, orderId));
}

/** RN-TES-11 · pagar una orden de compra, total o en parte, desde una cuenta. */
export async function createSupplierPayment(
  db: PrismaClient,
  ctx: EntriesContext,
  input: CreateSupplierPaymentInput,
  deps: SupplierPaymentsServiceDeps,
  idempotency: IdempotencyRequest | null,
): Promise<OrderPaymentsDto> {
  const { result } = await withIdempotentTx(db, ctx, idempotency, async (tx) => {
    // La cuenta y la orden vienen del cliente: se leen bajo RLS antes de usarlas (api.md,
    // «Verificación de pertenencia»).
    const first = await accountsRepo.findAccount(tx, ctx.tenantId, input.accountId);
    if (first === null) {
      fail("VALIDATION_ACCOUNT_NOT_FOUND", 400, "La cuenta elegida no existe.");
    }
    const code = await repo.orderCode(tx, ctx.tenantId, input.purchaseOrderId);
    if (code === null) {
      fail("VALIDATION_ORDER_NOT_FOUND", 400, "La orden de compra elegida no existe.");
    }

    // Si es la caja: primero la sesión, después lo que decide (el saldo y lo que falta de la orden).
    const openSessionId = first.is_cashbox ? await openSessionLocked(tx, ctx.tenantId) : null;
    const row = first.is_cashbox
      ? ((await accountsRepo.findAccount(tx, ctx.tenantId, input.accountId)) ?? first)
      : first;
    const balance = await repo.orderBalance(tx, input.purchaseOrderId);
    if (balance === null) {
      fail("VALIDATION_ORDER_NOT_FOUND", 400, "La orden de compra elegida no existe.");
    }

    const now = deps.clock.now();
    const planned = planSupplierPayment({
      order: {
        currency: balance.currency as AccountCurrency,
        status: balance.status,
        dueMinor: balance.due_minor,
        paidMinor: balance.paid_minor,
      },
      account: stateOf(row),
      amountMinor: BigInt(input.amountMinor),
      fxRateToPyg: input.fxRateToPyg ?? null,
      openSessionId,
      occurredAtMs: input.occurredAt === undefined ? null : Date.parse(input.occurredAt),
      nowMs: now.getTime(),
    });
    if (!planned.ok) rejectEntryError(planned.error);
    const { payment, movement, sessionId, occurredAtMs } = planned.value;
    const occurredAt = new Date(occurredAtMs);

    // La fila del pago primero (la guarda toma la orden y valida el tope), después su movimiento.
    const paymentId = await rejectingSqlStates(
      () =>
        repo.insertPayment(tx, {
          tenantId: ctx.tenantId,
          userId: ctx.userId,
          orderId: input.purchaseOrderId,
          kind: "payment",
          reversesPaymentId: null,
          currency: payment.amount.currency,
          amountMinor: payment.amount.minor,
          fxRateToPyg: payment.fxRateToPyg,
          amountPyg: payment.amountPyg.minor,
          reference: input.reference ?? null,
          reason: null,
          occurredAt,
          createdAt: now,
        }),
      WRITE_RULES,
    );
    await rejectingSqlStates(
      () =>
        repo.insertPaymentMovement(tx, {
          tenantId: ctx.tenantId,
          userId: ctx.userId,
          paymentId,
          accountId: input.accountId,
          sessionId,
          kind: "regular",
          direction: "out",
          currency: movement.amount.currency,
          amountMinor: movement.amount.minor,
          fxRateToPyg: movement.fxRateToPyg,
          amountPyg: movement.amountPyg.minor,
          concept: `Pago orden de compra ${code}`,
          reversesMovementId: null,
          occurredAt,
          createdAt: now,
        }),
      WRITE_RULES,
    );
    await audit(tx, ctx, "accounting.supplierPayments.create", "supplier_payments", paymentId, {
      purchaseOrderId: input.purchaseOrderId,
      accountId: input.accountId,
      currency: payment.amount.currency,
      amountMinor: payment.amount.minor.toString(),
      fxRateToPyg: payment.fxRateToPyg,
      amountPyg: payment.amountPyg.minor.toString(),
      accountAmountMinor: movement.amount.minor.toString(),
      reference: input.reference ?? null,
      occurredAt: occurredAt.toISOString(),
    });
    return {
      result: await loadOrderPayments(tx, ctx.tenantId, input.purchaseOrderId),
      statusCode: 200,
    };
  });
  return result;
}

/** RN-TES-11 · anular un pago con el inverso (del dueño): la fila y el movimiento, una sola vez. */
export async function reverseSupplierPayment(
  db: PrismaClient,
  ctx: EntriesContext,
  input: ReverseSupplierPaymentInput,
  deps: SupplierPaymentsServiceDeps,
  idempotency: IdempotencyRequest | null,
): Promise<OrderPaymentsDto> {
  const { result } = await withIdempotentTx(db, ctx, idempotency, async (tx) => {
    const original = await repo.findPayment(tx, ctx.tenantId, input.paymentId);
    if (original === null) throw toTRPCError(NOT_FOUND);
    // Anular el pago de la caja mueve la caja: pide además su permiso (la base lo vuelve a
    // comprobar). 403 y antes de escribir: quien llega acá ya ve el pago.
    if (
      original.session_id !== null &&
      !(await sessionHasPermission(tx, "accounting.cashbox:write"))
    ) {
      fail("FORBIDDEN_INSUFFICIENT_PERMISSION", 403, "No tenés permiso para escribir en la caja.");
    }
    // Orden de bloqueo: la sesión de caja del pago; la orden y la cuenta, después, en la base.
    const session =
      original.session_id === null
        ? null
        : await lockSession(tx, ctx.tenantId, original.session_id);
    const row = await accountsRepo.findAccount(tx, ctx.tenantId, original.account_id);
    if (row === null) throw toTRPCError(NOT_FOUND);
    const reversed = (await repo.listPayments(tx, ctx.tenantId, original.purchase_order_id)).some(
      (payment) => payment.reverses_payment_id === original.id,
    );

    const planned = planSupplierPaymentReversal({
      payment: {
        kind: original.kind === "reversal" ? "reversal" : "payment",
        amount: Money.of(original.amount_minor, original.currency as AccountCurrency),
        fxRateToPyg: original.fx_rate_to_pyg,
        amountPyg: Money.pyg(original.amount_pyg),
      },
      movement: {
        kind: original.movement_kind as AccountMovementKind,
        direction: original.movement_direction === "out" ? "out" : "in",
        amount: Money.of(
          original.movement_amount_minor,
          original.movement_currency as AccountCurrency,
        ),
        fxRateToPyg: original.movement_fx_rate_to_pyg,
        amountPyg: Money.pyg(original.movement_amount_pyg),
        sessionId: original.session_id,
        reversed,
      },
      account: stateOf(row),
      openSessionId: session?.status === "open" ? original.session_id : null,
    });
    if (!planned.ok) rejectAccountError(planned.error);
    const { payment, movement } = planned.value;

    const now = deps.clock.now();
    const reversalId = await rejectingSqlStates(
      () =>
        repo.insertPayment(tx, {
          tenantId: ctx.tenantId,
          userId: ctx.userId,
          orderId: original.purchase_order_id,
          kind: "reversal",
          reversesPaymentId: original.id,
          currency: payment.amount.currency,
          amountMinor: payment.amount.minor,
          fxRateToPyg: payment.fxRateToPyg,
          amountPyg: payment.amountPyg.minor,
          reference: null,
          reason: input.reason,
          occurredAt: now,
          createdAt: now,
        }),
      WRITE_RULES,
    );
    await rejectingSqlStates(
      () =>
        repo.insertPaymentMovement(tx, {
          tenantId: ctx.tenantId,
          userId: ctx.userId,
          paymentId: reversalId,
          accountId: original.account_id,
          sessionId: original.session_id,
          kind: "reversal",
          direction: movement.direction,
          currency: movement.amount.currency,
          amountMinor: movement.amount.minor,
          fxRateToPyg: movement.fxRateToPyg,
          amountPyg: movement.amountPyg.minor,
          concept: input.reason,
          reversesMovementId: original.movement_id,
          occurredAt: now,
          createdAt: now,
        }),
      WRITE_RULES,
    );
    await audit(tx, ctx, "accounting.supplierPayments.reverse", "supplier_payments", reversalId, {
      reversesPaymentId: original.id,
      purchaseOrderId: original.purchase_order_id,
      amountPyg: payment.amountPyg.minor.toString(),
      reason: input.reason,
    });
    return {
      result: await loadOrderPayments(tx, ctx.tenantId, original.purchase_order_id),
      statusCode: 200,
    };
  });
  return result;
}
