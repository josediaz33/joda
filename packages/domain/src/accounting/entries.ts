// Egresos, ingresos manuales y pagos a proveedor (WP-T05; docs/domain-rules.md RN-TES-10 y RN-TES-11).
//
// Un gasto, un retiro personal, una devolución personal y «otro ingreso» son UN movimiento del ledger
// de dinero con categoría; el pago a una orden de compra es un movimiento más una fila que dice de qué
// orden es y cuánto, EN LA MONEDA DE LA ORDEN, con los cuatro campos de RN-DIN-04. Nada se edita: se
// corrige con el movimiento inverso (RN-TES-02). Lo que decide cada operación vive acá; la base lo
// repite (`0061_expenses_supplier_payments.sql`) y el redondeo sale de `convertToPygAtRate`
// (`shared/money.ts`) y su espejo `app.round_pyg()`.
//
// Nada de asientos: contabilizar el gasto y el pago es del motor de posteo (WP-H01).
import { Money } from "../shared/money.js";
import { err, ok, type Result } from "../shared/result.js";
import {
  checkAccountMovement,
  planReversal,
  type AccountError,
  type AccountState,
  type RecordedMovement,
} from "./accounts.js";
import {
  prepareCashMovement,
  type CashboxError,
  type CashCurrency,
  type CashDirection,
  type PreparedCashMovement,
} from "./cashbox.js";
import { resolveTransferDate } from "./transfers.js";

/**
 * Tope del valor en guaraníes de UN egreso o pago (provisional, `docs/decisiones/WP-T05.md`): un
 * billón, como una transferencia. Muy por debajo de un `bigint`, así que ni la suma de muchos desborda
 * el saldo proyectado.
 */
export const MAX_ENTRY_PYG = 1_000_000_000_000_000n;

/** Los estados de una orden de compra que admiten pagos: aprobada o posterior (no borrador, ni en aprobación, ni cancelada). */
export const PAYABLE_ORDER_STATUSES = [
  "approved",
  "sent",
  "partially_received",
  "received",
] as const;
export type PayableOrderStatus = (typeof PAYABLE_ORDER_STATUSES)[number];

/**
 * El dólar en guaraníes de un egreso o un pago: entre 1.000 y 1.000.000 (provisional, como el de la
 * migración de saldos de T01). Fuera de ahí es un error de tipeo —el dólar ronda los 7.300— y el valor
 * en guaraníes saldría absurdo.
 */
export const MIN_FX_RATE_TO_PYG = 1000;
export const MAX_FX_RATE_TO_PYG = 1_000_000;

function fxRateInRange(rate: string): boolean {
  const value = Number(rate);
  return value >= MIN_FX_RATE_TO_PYG && value < MAX_FX_RATE_TO_PYG;
}

export type EntryError =
  | AccountError
  | CashboxError
  /** La cuenta es la caja y no hay una sesión abierta (RN-CAJ-05). */
  | { readonly code: "CASH_CLOSED" }
  | { readonly code: "DATE_IN_FUTURE" }
  /** Lo de la caja ocurre en el momento: no se elige otra fecha. */
  | { readonly code: "CASH_DATE_NOT_ALLOWED" }
  | { readonly code: "AMOUNT_TOO_LARGE" }
  /** El tipo de cambio de un movimiento en dólares es inverosímil (fuera de 1.000 a 1.000.000). */
  | { readonly code: "FX_RATE_OUT_OF_RANGE" };

export type SupplierPaymentError =
  | EntryError
  | { readonly code: "ORDER_NOT_PAYABLE"; readonly status: string }
  | { readonly code: "EXCEEDS_REMAINING"; readonly remaining: Money }
  /** Una orden en guaraníes no se paga desde una cuenta en dólares. */
  | { readonly code: "ORDER_ACCOUNT_CURRENCY" };

export interface EntryInput {
  readonly account: AccountState;
  /** El sentido respecto de la cuenta: `out` un gasto o retiro, `in` un ingreso manual. */
  readonly direction: CashDirection;
  /** En la unidad menor de la moneda de la cuenta. Positivo. */
  readonly amountMinor: bigint;
  /** Obligatorio si la cuenta es en dólares, prohibido si es en guaraníes. */
  readonly fxRateToPyg: string | null;
  /** La sesión de caja abierta, o `null` si no hay. Solo importa si la cuenta es la caja. */
  readonly openSessionId: string | null;
  /** `null` = ahora. */
  readonly occurredAtMs: number | null;
  readonly nowMs: number;
}

export interface EntryPlan {
  readonly movement: PreparedCashMovement;
  /** La sesión de caja si la cuenta es la caja; `null` fuera de ella. */
  readonly sessionId: string | null;
  readonly occurredAtMs: number;
}

/**
 * RN-TES-10 · un gasto o ingreso manual: la cuenta activa y, si es la caja, con sesión abierta y sin
 * quedar negativa; los cuatro campos del dinero; la fecha puede ser anterior y nunca futura, y la de
 * la caja es la de ahora. Un importe que no es positivo es un bug del llamador (el contrato lo rechaza
 * antes): excepción.
 */
export function planEntry(input: EntryInput): Result<EntryPlan, EntryError> {
  const { account } = input;
  if (account.isCashbox && input.openSessionId === null) return err({ code: "CASH_CLOSED" });
  const date = resolveTransferDate({
    occurredAtMs: input.occurredAtMs,
    nowMs: input.nowMs,
    touchesCashbox: account.isCashbox,
  });
  // `resolveTransferDate` solo falla con la fecha futura o con una fecha elegida en la caja.
  if (!date.ok) return err(date.error as EntryError);
  const prepared = prepareCashMovement({
    direction: input.direction,
    currency: account.balance.currency as CashCurrency,
    amountMinor: input.amountMinor,
    fxRateToPyg: input.fxRateToPyg,
  });
  if (!prepared.ok) return prepared;
  if (prepared.value.amount.currency === "USD" && !fxRateInRange(prepared.value.fxRateToPyg)) {
    return err({ code: "FX_RATE_OUT_OF_RANGE" });
  }
  if (prepared.value.amountPyg.minor > MAX_ENTRY_PYG) return err({ code: "AMOUNT_TOO_LARGE" });
  const allowed = checkAccountMovement(account, input.direction, prepared.value.amount);
  if (!allowed.ok) return allowed;
  return ok({
    movement: prepared.value,
    sessionId: account.isCashbox ? input.openSessionId : null,
    occurredAtMs: date.value,
  });
}

export interface OrderPaymentState {
  readonly currency: CashCurrency;
  readonly status: string;
  /** Lo que se le debe al proveedor, en la moneda de la orden. */
  readonly dueMinor: bigint;
  /** Lo pagado, neto de lo anulado, en la moneda de la orden. */
  readonly paidMinor: bigint;
}

export type OrderPaymentStatus = "unpaid" | "partial" | "paid";

export interface OrderPaymentSummary {
  readonly dueMinor: bigint;
  readonly paidMinor: bigint;
  /** Lo que falta, nunca negativo. */
  readonly remainingMinor: bigint;
  readonly status: OrderPaymentStatus;
}

/** RN-TES-11 · cuánto se pagó y cuánto falta de una orden: sin pagos, con pagos parciales o saldada. */
export function summarizeOrderPayments(dueMinor: bigint, paidMinor: bigint): OrderPaymentSummary {
  const remainingMinor = dueMinor > paidMinor ? dueMinor - paidMinor : 0n;
  const status: OrderPaymentStatus =
    paidMinor <= 0n ? "unpaid" : remainingMinor === 0n ? "paid" : "partial";
  return { dueMinor, paidMinor, remainingMinor, status };
}

export interface SupplierPaymentInput {
  readonly order: OrderPaymentState;
  readonly account: AccountState;
  /** En la moneda de la ORDEN. Positivo. */
  readonly amountMinor: bigint;
  /** El cambio del pago: obligatorio si la orden es en dólares, prohibido si es en guaraníes. */
  readonly fxRateToPyg: string | null;
  readonly openSessionId: string | null;
  readonly occurredAtMs: number | null;
  readonly nowMs: number;
}

/** La fila del pago: en la moneda de la orden, con los cuatro campos. */
export interface PlannedPayment {
  readonly amount: Money;
  readonly fxRateToPyg: string;
  readonly amountPyg: Money;
}

export interface SupplierPaymentPlan {
  readonly payment: PlannedPayment;
  /** El movimiento de la cuenta, en la moneda de la cuenta (de dólares a guaraníes, su valor). */
  readonly movement: PreparedCashMovement;
  readonly sessionId: string | null;
  readonly occurredAtMs: number;
}

/**
 * RN-TES-11 · un pago a una orden de compra. La orden está aprobada o más (no borrador, en aprobación
 * ni cancelada) y el pago no supera lo que falta (provisional: sin pagar de más). El importe es en la
 * moneda de la orden; si la cuenta es en guaraníes y la orden en dólares, la cuenta recibe el valor en
 * guaraníes y el pago conserva los cuatro campos en dólares; una orden en guaraníes se paga solo desde
 * una cuenta en guaraníes.
 */
export function planSupplierPayment(
  input: SupplierPaymentInput,
): Result<SupplierPaymentPlan, SupplierPaymentError> {
  const { order, account } = input;
  if (!(PAYABLE_ORDER_STATUSES as readonly string[]).includes(order.status)) {
    return err({ code: "ORDER_NOT_PAYABLE", status: order.status });
  }
  const accountCurrency = account.balance.currency as CashCurrency;
  if (order.currency === "PYG" && accountCurrency === "USD") {
    return err({ code: "ORDER_ACCOUNT_CURRENCY" });
  }
  const remaining = summarizeOrderPayments(order.dueMinor, order.paidMinor).remainingMinor;
  if (input.amountMinor > remaining) {
    return err({ code: "EXCEEDS_REMAINING", remaining: Money.of(remaining, order.currency) });
  }
  const prepared = prepareCashMovement({
    direction: "out",
    currency: order.currency,
    amountMinor: input.amountMinor,
    fxRateToPyg: input.fxRateToPyg,
  });
  if (!prepared.ok) return prepared;
  const { amount, fxRateToPyg, amountPyg } = prepared.value;
  if (amount.currency === "USD" && !fxRateInRange(fxRateToPyg)) {
    return err({ code: "FX_RATE_OUT_OF_RANGE" });
  }
  if (amountPyg.minor > MAX_ENTRY_PYG) return err({ code: "AMOUNT_TOO_LARGE" });

  // La cuenta recibe el pago en su moneda: la misma si coinciden; si no (orden en dólares, cuenta en
  // guaraníes), el valor en guaraníes.
  const movement: PreparedCashMovement =
    accountCurrency === order.currency
      ? { direction: "out", amount, fxRateToPyg, amountPyg }
      : { direction: "out", amount: amountPyg, fxRateToPyg: "1", amountPyg };
  const entry = planEntry({
    account,
    direction: "out",
    amountMinor: movement.amount.minor,
    fxRateToPyg: accountCurrency === "USD" ? movement.fxRateToPyg : null,
    openSessionId: input.openSessionId,
    occurredAtMs: input.occurredAtMs,
    nowMs: input.nowMs,
  });
  if (!entry.ok) return entry;
  return ok({
    payment: { amount, fxRateToPyg, amountPyg },
    movement,
    sessionId: entry.value.sessionId,
    occurredAtMs: entry.value.occurredAtMs,
  });
}

export interface RecordedSupplierPayment {
  readonly kind: "payment" | "reversal";
  readonly amount: Money;
  readonly fxRateToPyg: string;
  readonly amountPyg: Money;
}

export interface SupplierPaymentReversalPlan {
  readonly payment: PlannedPayment;
  readonly movement: PreparedCashMovement;
  /**
   * La sesión de caja donde entra el inverso: la ABIERTA de ahora si el pago salió de la caja (el
   * original puede estar en una sesión ya cerrada); `null` fuera de la caja.
   */
  readonly sessionId: string | null;
}

export type SupplierPaymentReversalError = AccountError | { readonly code: "CASH_CLOSED" };

/**
 * RN-TES-11 · anular un pago: la fila inversa y el movimiento inverso, espejo del original, una sola
 * vez. Un inverso no se anula. Un pago en efectivo se anula con la plata que vuelve a la caja DE AHORA:
 * el inverso entra en la sesión abierta (el arqueo de la cerrada ya está hecho y no se toca) y sin caja
 * abierta se rechaza. Si no, la orden quedaría pagada para siempre (provisional, `docs/decisiones/WP-T05.md`).
 */
export function planSupplierPaymentReversal(input: {
  readonly payment: RecordedSupplierPayment;
  readonly movement: RecordedMovement;
  readonly account: AccountState;
  readonly openSessionId: string | null;
}): Result<SupplierPaymentReversalPlan, SupplierPaymentReversalError> {
  if (input.payment.kind === "reversal") {
    return err({ code: "MOVEMENT_NOT_REVERSIBLE", kind: "reversal" });
  }
  const inCashbox = input.movement.sessionId !== null;
  if (inCashbox && input.openSessionId === null) return err({ code: "CASH_CLOSED" });
  // El espejo se valida contra la sesión de ahora: la del original puede ser una ya cerrada.
  const sessionId = inCashbox ? input.openSessionId : null;
  const movement = planReversal(
    input.account,
    { ...input.movement, sessionId },
    input.openSessionId,
  );
  if (!movement.ok) return movement;
  return ok({
    payment: {
      amount: input.payment.amount,
      fxRateToPyg: input.payment.fxRateToPyg,
      amountPyg: input.payment.amountPyg,
    },
    movement: movement.value,
    sessionId,
  });
}
