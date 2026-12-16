// Cuentas de dinero (WP-T01; docs/domain-rules.md RN-TES-01…07).
//
// Un ledger único de movimientos que solo se agregan, y un saldo por cuenta que es su proyección.
// `direction` es SIEMPRE el sentido del dinero respecto de la cuenta (`in` entra, `out` sale); el
// signo del saldo lo decide el tipo de cuenta y vive acá y en su espejo de la base,
// `app.account_balance_delta` (`0057_financial_accounts.sql`). En ningún otro lado.
//
// Nada de asientos: contabilizar es del motor de posteo (WP-H01).
import { InvalidMoneyAmountError } from "../shared/errors.js";
import { Money } from "../shared/money.js";
import { err, ok, type Result } from "../shared/result.js";
import {
  CASH_CURRENCIES,
  type CashCurrency,
  type CashDirection,
  type PreparedCashMovement,
} from "./cashbox.js";

/** RN-TES-01: efectivo, banco, billetera, tarjeta de crédito, deuda u otra. */
export const ACCOUNT_TYPES = ["cash", "bank", "wallet", "credit_card", "debt", "other"] as const;
export type AccountType = (typeof ACCOUNT_TYPES)[number];

/** Las mismas dos monedas que la caja. */
export const ACCOUNT_CURRENCIES = CASH_CURRENCIES;
export type AccountCurrency = CashCurrency;

/**
 * `regular` lo registra una operación (hoy, la caja); `cash_opening` y `cash_count` son las
 * diferencias que escribe la base al abrir y al cerrar la caja; `transfer` es una pata de una
 * transferencia entre cuentas (WP-T03).
 */
export const ACCOUNT_MOVEMENT_KINDS = [
  "regular",
  "opening_balance",
  "adjustment",
  "reversal",
  "cash_opening",
  "cash_count",
  "transfer",
] as const;
export type AccountMovementKind = (typeof ACCOUNT_MOVEMENT_KINDS)[number];

/** RN-TES-03 · en tarjeta y deuda el saldo es lo que se debe. */
export function isLiabilityAccount(type: AccountType): boolean {
  return type === "credit_card" || type === "debt";
}

/** RN-TES-03 · el sentido que SUBE el saldo de una cuenta de este tipo. */
export function increasingDirection(type: AccountType): CashDirection {
  return isLiabilityAccount(type) ? "out" : "in";
}

/** El sentido que lo baja. */
export function decreasingDirection(type: AccountType): CashDirection {
  return isLiabilityAccount(type) ? "in" : "out";
}

/** RN-TES-03 · cuánto cambia el saldo, con signo, en la moneda del importe. */
export function balanceDelta(type: AccountType, direction: CashDirection, amount: Money): Money {
  return direction === increasingDirection(type)
    ? amount
    : Money.zero(amount.currency).minus(amount);
}

/** La cuenta del plan contable que toma una cuenta nueva si no se elige otra. */
export function defaultChartAccountCode(type: AccountType, currency: AccountCurrency): string {
  switch (type) {
    case "cash":
      return currency === "PYG" ? "1.1.01.001" : "1.1.01.002";
    case "bank":
      return "1.1.01.010";
    case "wallet":
      return "1.1.01.030";
    case "other":
      return "1.1.01.040";
    case "credit_card":
      return "2.1.04.001";
    case "debt":
      return "2.1.05.001";
  }
}

export type AccountError =
  | { readonly code: "ACCOUNT_ARCHIVED" }
  | { readonly code: "ACCOUNT_NATURE_CHANGE" }
  | { readonly code: "CASHBOX_ACCOUNT" }
  | { readonly code: "INSUFFICIENT_FUNDS"; readonly balance: Money; readonly requested: Money }
  | { readonly code: "ACCOUNT_HAS_BALANCE"; readonly balance: Money }
  | { readonly code: "MOVEMENT_NOT_REVERSIBLE"; readonly kind: AccountMovementKind }
  | { readonly code: "MOVEMENT_ALREADY_REVERSED" }
  | { readonly code: "CASH_SESSION_CLOSED" };

export interface AccountState {
  readonly type: AccountType;
  readonly isCashbox: boolean;
  readonly archived: boolean;
  /** En la moneda de la cuenta. En tarjeta y deuda, lo que se debe. */
  readonly balance: Money;
}

/**
 * RN-TES-04 · un movimiento no entra en una cuenta archivada, y el efectivo de la caja no queda
 * negativo. Las demás cuentas sí pueden (sobregiro; en una tarjeta o deuda, saldo a favor). Otra
 * moneda que la de la cuenta es un bug del llamador.
 */
export function checkAccountMovement(
  account: AccountState,
  direction: CashDirection,
  amount: Money,
): Result<Money, AccountError> {
  if (!(amount.minor > 0n)) {
    throw new InvalidMoneyAmountError(
      `Un movimiento es por un importe positivo, recibido ${amount.minor}.`,
    );
  }
  if (account.archived) return err({ code: "ACCOUNT_ARCHIVED" });
  const next = account.balance.plus(balanceDelta(account.type, direction, amount));
  if (account.isCashbox && next.isNegative()) {
    return err({ code: "INSUFFICIENT_FUNDS", balance: account.balance, requested: amount });
  }
  return ok(next);
}

/**
 * RN-TES-02 · el ajuste manual y el saldo inicial no son de las cuentas de caja: su saldo lo fijan
 * la apertura, los movimientos y el arqueo (RN-TES-05).
 */
export function checkManualChange(account: AccountState): Result<void, AccountError> {
  return account.isCashbox ? err({ code: "CASHBOX_ACCOUNT" }) : ok(undefined);
}

export interface RecordedMovement {
  readonly kind: AccountMovementKind;
  readonly direction: CashDirection;
  readonly amount: Money;
  readonly fxRateToPyg: string;
  readonly amountPyg: Money;
  /** La sesión de caja en la que se registró, o `null` fuera de la caja. */
  readonly sessionId: string | null;
  readonly reversed: boolean;
}

/**
 * RN-TES-02 · el movimiento inverso: mismo importe, mismo cambio y sentido contrario, una sola
 * vez. No se anula un inverso ni una diferencia de arqueo. Uno de caja se anula solo mientras su
 * sesión sigue abierta: cerrada, el arqueo ya absorbió el error y anularlo lo corregiría dos veces.
 */
export function planReversal(
  account: AccountState,
  original: RecordedMovement,
  openSessionId: string | null,
): Result<PreparedCashMovement, AccountError> {
  if (
    original.kind === "reversal" ||
    original.kind === "cash_opening" ||
    original.kind === "cash_count"
  ) {
    return err({ code: "MOVEMENT_NOT_REVERSIBLE", kind: original.kind });
  }
  if (original.reversed) return err({ code: "MOVEMENT_ALREADY_REVERSED" });
  if (original.sessionId !== null && original.sessionId !== openSessionId) {
    return err({ code: "CASH_SESSION_CLOSED" });
  }
  const direction = original.direction === "in" ? "out" : "in";
  const allowed = checkAccountMovement(account, direction, original.amount);
  if (!allowed.ok) return allowed;
  return ok({
    direction,
    amount: original.amount,
    fxRateToPyg: original.fxRateToPyg,
    amountPyg: original.amountPyg,
  });
}

/**
 * RN-TES-07 · el tipo se corrige sin cambiar de naturaleza (de activo a deuda se invertiría el
 * sentido del historial) y el de las cuentas de la caja no se toca.
 */
export function checkTypeChange(
  account: AccountState,
  next: AccountType,
): Result<void, AccountError> {
  if (next === account.type) return ok(undefined);
  if (account.isCashbox) return err({ code: "CASHBOX_ACCOUNT" });
  if (isLiabilityAccount(next) !== isLiabilityAccount(account.type)) {
    return err({ code: "ACCOUNT_NATURE_CHANGE" });
  }
  return ok(undefined);
}

/** RN-TES-07 · se archiva una cuenta que no es de la caja y no tiene saldo. */
export function checkArchive(account: AccountState): Result<void, AccountError> {
  if (account.isCashbox) return err({ code: "CASHBOX_ACCOUNT" });
  if (!account.balance.isZero()) {
    return err({ code: "ACCOUNT_HAS_BALANCE", balance: account.balance });
  }
  return ok(undefined);
}
