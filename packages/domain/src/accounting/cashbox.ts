// Caja y arqueo (WP-C22; RF-CTB-02, docs/domain-rules.md RN-CAJ-01…05).
//
// Una sesión de caja se abre con el fondo contado en cada moneda (guaraníes y dólares), recibe
// entradas y salidas de efectivo y se cierra con el arqueo: lo contado contra lo esperado. El
// esperado NO es un saldo guardado: se deriva del fondo y de los movimientos, que solo se agregan
// (RN-CAJ-02, RN-CAJ-03). La base lo vuelve a comprobar al cerrar (`0054_cash_sessions.sql`).
//
// Nada de asientos: contabilizar la caja y su diferencia es del motor de posteo (WP-H01).
import { convertToPygAtRate, Money } from "../shared/money.js";
import { InvalidMoneyAmountError } from "../shared/errors.js";
import { err, ok, type Result } from "../shared/result.js";

/** RF-CTB-02: la caja maneja guaraníes y dólares. */
export const CASH_CURRENCIES = ["PYG", "USD"] as const;
export type CashCurrency = (typeof CASH_CURRENCIES)[number];

export type CashDirection = "in" | "out";

export type CashSessionStatus = "open" | "closed";

/** Un importe por moneda de la caja, cada uno en su propia moneda (USD en centavos). */
export interface CashTotals {
  readonly PYG: Money;
  readonly USD: Money;
}

/** Un movimiento ya registrado: lo que hace falta para derivar el esperado. */
export interface CashMovement {
  readonly direction: CashDirection;
  readonly amount: Money;
}

export interface CashMovementInput {
  readonly direction: CashDirection;
  readonly currency: CashCurrency;
  /** En la unidad menor de la moneda: guaraníes enteros o centavos de dólar. Positivo. */
  readonly amountMinor: bigint;
  /** Obligatorio en USD, prohibido en PYG (el de los guaraníes es 1). */
  readonly fxRateToPyg: string | null;
}

/** Los cuatro campos del dinero (RN-DIN-04) de un movimiento listo para registrar. */
export interface PreparedCashMovement {
  readonly direction: CashDirection;
  readonly amount: Money;
  readonly fxRateToPyg: string;
  readonly amountPyg: Money;
}

export interface CashCount {
  readonly expected: CashTotals;
  readonly counted: CashTotals;
  readonly differences: CashTotals;
  readonly balanced: boolean;
}

export type CashboxError =
  | { readonly code: "CASH_SESSION_CLOSED" }
  | { readonly code: "FX_RATE_REQUIRED" }
  | { readonly code: "FX_RATE_NOT_ALLOWED" }
  | {
      readonly code: "INSUFFICIENT_CASH";
      readonly currency: CashCurrency;
      readonly available: Money;
      readonly requested: Money;
    }
  | { readonly code: "CLOSING_NOTE_REQUIRED"; readonly differences: CashTotals }
  | { readonly code: "OPENING_NOTE_REQUIRED"; readonly differences: CashTotals };

const PYG_FX_RATE = "1";

function assertCashCurrency(amount: Money): CashCurrency {
  if (amount.currency !== "PYG" && amount.currency !== "USD") {
    throw new InvalidMoneyAmountError(
      `La caja maneja guaraníes y dólares; recibió un importe en ${amount.currency}.`,
    );
  }
  return amount.currency;
}

function assertNotNegative(totals: CashTotals, what: string): void {
  for (const currency of CASH_CURRENCIES) {
    if (totals[currency].currency !== currency) {
      throw new InvalidMoneyAmountError(`${what} en ${currency} no está en ${currency}.`);
    }
    if (totals[currency].isNegative()) {
      throw new InvalidMoneyAmountError(`${what} en ${currency} no puede ser negativo.`);
    }
  }
}

/** Cero en cada moneda de la caja. */
export function zeroCashTotals(): CashTotals {
  return { PYG: Money.zero("PYG"), USD: Money.zero("USD") };
}

/**
 * RN-CAJ-02 · arma los cuatro campos de un movimiento. En PYG el tipo de cambio es 1 y el snapshot
 * es el mismo importe; en USD el snapshot se calcula UNA vez con el tipo de cambio del momento
 * (RN-DIN-04). Pedir el tipo de cambio que falta o sobra es un fallo que el usuario puede provocar
 * (Result); un importe que no es positivo, un bug del llamador (el contrato lo rechaza antes).
 */
export function prepareCashMovement(
  input: CashMovementInput,
): Result<PreparedCashMovement, CashboxError> {
  if (input.amountMinor <= 0n) {
    throw new InvalidMoneyAmountError(
      `Un movimiento de caja es por un importe positivo, recibido ${input.amountMinor}.`,
    );
  }
  if (input.currency === "PYG") {
    if (input.fxRateToPyg !== null) return err({ code: "FX_RATE_NOT_ALLOWED" });
    const amount = Money.pyg(input.amountMinor);
    return ok({
      direction: input.direction,
      amount,
      fxRateToPyg: PYG_FX_RATE,
      amountPyg: amount,
    });
  }
  if (input.fxRateToPyg === null) return err({ code: "FX_RATE_REQUIRED" });
  const amount = Money.of(input.amountMinor, "USD");
  return ok({
    direction: input.direction,
    amount,
    fxRateToPyg: input.fxRateToPyg,
    amountPyg: convertToPygAtRate(amount, input.fxRateToPyg),
  });
}

/**
 * RN-CAJ-03 · el efectivo esperado, por moneda: fondo inicial + entradas − salidas. Cada moneda se
 * suma en la suya; nunca se convierte (RN-DIN-03).
 */
export function expectedCash(opening: CashTotals, movements: readonly CashMovement[]): CashTotals {
  assertNotNegative(opening, "El fondo inicial");
  const totals = { PYG: opening.PYG, USD: opening.USD };
  for (const movement of movements) {
    const currency = assertCashCurrency(movement.amount);
    totals[currency] =
      movement.direction === "in"
        ? totals[currency].plus(movement.amount)
        : totals[currency].minus(movement.amount);
  }
  return totals;
}

/**
 * RN-CAJ-03 · una salida no deja negativo el efectivo de SU moneda, y solo se registra en una
 * sesión abierta. Una entrada solo pide la sesión abierta.
 */
export function checkCashMovement(
  status: CashSessionStatus,
  expected: CashTotals,
  movement: PreparedCashMovement,
): Result<void, CashboxError> {
  if (status !== "open") return err({ code: "CASH_SESSION_CLOSED" });
  if (movement.direction === "in") return ok(undefined);
  const currency = assertCashCurrency(movement.amount);
  const available = expected[currency];
  if (available.compare(movement.amount) < 0) {
    return err({ code: "INSUFFICIENT_CASH", currency, available, requested: movement.amount });
  }
  return ok(undefined);
}

/**
 * RN-TES-05 · una diferencia en dólares entra al ledger con sus cuatro campos: pide el tipo de
 * cambio. Sin diferencia en dólares no se manda ninguno.
 */
function checkDifferenceRate(
  differences: CashTotals,
  fxRateToPyg: string | null,
): Result<void, CashboxError> {
  if (differences.USD.isZero()) {
    return fxRateToPyg === null ? ok(undefined) : err({ code: "FX_RATE_NOT_ALLOWED" });
  }
  return fxRateToPyg === null ? err({ code: "FX_RATE_REQUIRED" }) : ok(undefined);
}

/**
 * RN-CAJ-01 · abrir: el fondo contado contra el efectivo que dicen los libros (`onBooks`, lo que
 * dejó el último arqueo; cero en la primera apertura). Si difieren, la nota es obligatoria, igual
 * que al cerrar.
 */
export function openCashSession(input: {
  readonly onBooks: CashTotals;
  readonly opening: CashTotals;
  readonly note: string | null;
  readonly fxRateToPyg: string | null;
}): Result<{ readonly differences: CashTotals }, CashboxError> {
  assertNotNegative(input.opening, "El fondo inicial");
  const differences: CashTotals = {
    PYG: input.opening.PYG.minus(input.onBooks.PYG),
    USD: input.opening.USD.minus(input.onBooks.USD),
  };
  const balanced = differences.PYG.isZero() && differences.USD.isZero();
  if (!balanced && (input.note?.trim() ?? "").length === 0) {
    return err({ code: "OPENING_NOTE_REQUIRED", differences });
  }
  const rate = checkDifferenceRate(differences, input.fxRateToPyg);
  return rate.ok ? ok({ differences }) : rate;
}

/**
 * RN-CAJ-04 · el arqueo: lo contado contra lo esperado, por moneda (diferencia = contado −
 * esperado; negativa es faltante, positiva sobrante). Si no cuadra en alguna moneda, la nota que lo
 * explica es obligatoria. Una sesión ya cerrada no se vuelve a arquear.
 */
export function closeCashSession(input: {
  readonly status: CashSessionStatus;
  readonly expected: CashTotals;
  readonly counted: CashTotals;
  readonly note: string | null;
  readonly fxRateToPyg: string | null;
}): Result<CashCount, CashboxError> {
  if (input.status !== "open") return err({ code: "CASH_SESSION_CLOSED" });
  assertNotNegative(input.counted, "Lo contado");
  const differences: CashTotals = {
    PYG: input.counted.PYG.minus(input.expected.PYG),
    USD: input.counted.USD.minus(input.expected.USD),
  };
  const balanced = differences.PYG.isZero() && differences.USD.isZero();
  const note = input.note?.trim() ?? "";
  if (!balanced && note.length === 0) return err({ code: "CLOSING_NOTE_REQUIRED", differences });
  const rate = checkDifferenceRate(differences, input.fxRateToPyg);
  if (!rate.ok) return rate;
  return ok({ expected: input.expected, counted: input.counted, differences, balanced });
}
