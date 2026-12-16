// Transferencias entre cuentas propias (WP-T03; docs/domain-rules.md RN-TES-09).
//
// Una transferencia son DOS movimientos del ledger de dinero, la salida del origen y la entrada al
// destino, ligados entre sí y escritos en una sola transacción. Pagar una tarjeta o una deuda es una
// transferencia hacia esa cuenta: el signo del saldo lo pone `balanceDelta` (RN-TES-03), no esto.
//
// Si las monedas difieren, el importe es el de la cuenta en dólares y el tipo de cambio fija el
// valor en guaraníes de las dos patas (el mismo `amountPyg`, snapshot de RN-DIN-04); el redondeo sale
// de `convertToPygAtRate` (`shared/money.ts`) y su espejo `app.round_pyg()`. Las patas se devuelven
// en orden ascendente de cuenta, que es el orden en que se bloquean y se insertan (RN-TES-04).
//
// Nada de asientos: contabilizar es del motor de posteo (WP-H01).
import { Money } from "../shared/money.js";
import { err, ok, type Result } from "../shared/result.js";
import {
  checkAccountMovement,
  planReversal,
  type AccountError,
  type AccountState,
  type RecordedMovement,
} from "./accounts.js";
import { prepareCashMovement, type CashboxError, type CashDirection } from "./cashbox.js";

export type TransferError =
  | AccountError
  | CashboxError
  | { readonly code: "SAME_ACCOUNT" }
  /** Una de las cuentas es la caja y no hay una sesión abierta. */
  | { readonly code: "CASH_CLOSED" }
  | { readonly code: "DATE_IN_FUTURE" }
  /** Una pata de la caja ocurre en el momento: no se elige otra fecha. */
  | { readonly code: "CASH_DATE_NOT_ALLOWED" }
  /** El valor en guaraníes pasa el tope: con un cambio de seis cifras el snapshot desbordaría. */
  | { readonly code: "AMOUNT_TOO_LARGE" };

/**
 * Tope del valor en guaraníes de UNA transferencia (provisional, `docs/decisiones/WP-T03.md`): un
 * billón. Muy por encima de cualquier operación real y a tres órdenes de magnitud de un `bigint`,
 * así que ni sumas de muchas transferencias grandes desbordan el saldo proyectado.
 */
export const MAX_TRANSFER_PYG = 1_000_000_000_000_000n;

export interface TransferAccount {
  readonly id: string;
  readonly state: AccountState;
}

export interface TransferInput {
  readonly from: TransferAccount;
  readonly to: TransferAccount;
  /** En la moneda de las dos cuentas; si difieren, en la de la que está en dólares. Positivo. */
  readonly amountMinor: bigint;
  /** Obligatorio si alguna cuenta es en dólares, prohibido si las dos son en guaraníes. */
  readonly fxRateToPyg: string | null;
  /** La sesión de caja abierta, o `null` si no hay. */
  readonly openSessionId: string | null;
}

/** Una pata lista para registrar, con los cuatro campos del dinero (RN-DIN-04). */
export interface TransferLeg {
  readonly accountId: string;
  readonly direction: CashDirection;
  readonly amount: Money;
  readonly fxRateToPyg: string;
  readonly amountPyg: Money;
  /** La sesión de caja si la cuenta es la caja; `null` fuera de ella. */
  readonly sessionId: string | null;
}

export interface TransferPlan {
  /** En orden ascendente de `accountId`: el orden de bloqueo y de inserción. */
  readonly legs: readonly [TransferLeg, TransferLeg];
}

function byAccountId<T extends { readonly accountId: string }>(a: T, b: T): [T, T] {
  return a.accountId.toLowerCase() < b.accountId.toLowerCase() ? [a, b] : [b, a];
}

/**
 * RN-TES-09 · arma las dos patas de una transferencia y comprueba cada una contra su cuenta:
 * origen distinto de destino, cuentas activas, la caja solo con sesión abierta y sin quedar
 * negativa; las demás cuentas pueden quedar en rojo (RN-TES-04). Un importe que no es positivo es un
 * bug del llamador (el contrato lo rechaza antes): excepción.
 */
export function planTransfer(input: TransferInput): Result<TransferPlan, TransferError> {
  const { from, to } = input;
  if (from.id.toLowerCase() === to.id.toLowerCase()) return err({ code: "SAME_ACCOUNT" });
  const touchesCashbox = from.state.isCashbox || to.state.isCashbox;
  if (touchesCashbox && input.openSessionId === null) return err({ code: "CASH_CLOSED" });

  const fromCurrency = from.state.balance.currency;
  const toCurrency = to.state.balance.currency;
  // La moneda que manda el importe: la de las dos, o el dólar cuando difieren.
  const amountCurrency =
    fromCurrency === toCurrency || fromCurrency === "USD" ? fromCurrency : toCurrency;
  const prepared = prepareCashMovement({
    direction: "out",
    currency: amountCurrency === "USD" ? "USD" : "PYG",
    amountMinor: input.amountMinor,
    fxRateToPyg: input.fxRateToPyg,
  });
  if (!prepared.ok) return prepared;
  const { amount, fxRateToPyg, amountPyg } = prepared.value;
  if (amountPyg.minor > MAX_TRANSFER_PYG) return err({ code: "AMOUNT_TOO_LARGE" });

  const sessionOf = (account: TransferAccount) =>
    account.state.isCashbox ? input.openSessionId : null;
  // En una pata en guaraníes de una transferencia entre monedas, el importe ES el valor en guaraníes.
  const legOf = (account: TransferAccount, direction: CashDirection): TransferLeg =>
    account.state.balance.currency === amount.currency
      ? {
          accountId: account.id,
          direction,
          amount,
          fxRateToPyg,
          amountPyg,
          sessionId: sessionOf(account),
        }
      : {
          accountId: account.id,
          direction,
          amount: amountPyg,
          fxRateToPyg: "1",
          amountPyg,
          sessionId: sessionOf(account),
        };

  const out = legOf(from, "out");
  const incoming = legOf(to, "in");
  for (const [account, leg] of [
    [from, out],
    [to, incoming],
  ] as const) {
    const allowed = checkAccountMovement(account.state, leg.direction, leg.amount);
    if (!allowed.ok) return allowed;
  }
  return ok({ legs: byAccountId(out, incoming) });
}

/** RN-TES-09 · una pata ya registrada de la transferencia que se anula. */
export interface RecordedLeg {
  readonly id: string;
  readonly account: TransferAccount;
  readonly movement: RecordedMovement;
}

export interface ReversalLeg extends TransferLeg {
  /** La pata original que esta anula. */
  readonly reversesMovementId: string;
}

export interface TransferReversalPlan {
  readonly legs: readonly [ReversalLeg, ReversalLeg];
}

/**
 * RN-TES-09 · el inverso de una transferencia son las dos patas juntas, una sola vez: cada pata
 * espeja a su original (RN-TES-02). Una pata de la caja se anula solo con su sesión abierta; el
 * efectivo de la caja no queda negativo. Si alguna pata no se puede anular, no se anula ninguna.
 */
export function planTransferReversal(
  legs: readonly [RecordedLeg, RecordedLeg],
  openSessionId: string | null,
): Result<TransferReversalPlan, AccountError> {
  const planned: ReversalLeg[] = [];
  for (const leg of legs) {
    const reversal = planReversal(leg.account.state, leg.movement, openSessionId);
    if (!reversal.ok) return reversal;
    planned.push({
      accountId: leg.account.id,
      direction: reversal.value.direction,
      amount: reversal.value.amount,
      fxRateToPyg: reversal.value.fxRateToPyg,
      amountPyg: reversal.value.amountPyg,
      sessionId: leg.movement.sessionId,
      reversesMovementId: leg.id,
    });
  }
  return ok({ legs: byAccountId(planned[0]!, planned[1]!) });
}

/**
 * RN-TES-09 · la fecha de la transferencia: la que se elige (puede ser anterior, como en el v2) o,
 * sin elegir, la de ahora. Nunca futura, y una transferencia desde o hacia la caja ocurre en el
 * momento: no admite otra fecha. Los instantes entran como milisegundos (el dominio no lee relojes).
 */
export function resolveTransferDate(input: {
  readonly occurredAtMs: number | null;
  readonly nowMs: number;
  readonly touchesCashbox: boolean;
}): Result<number, TransferError> {
  if (input.occurredAtMs === null) return ok(input.nowMs);
  if (input.touchesCashbox) return err({ code: "CASH_DATE_NOT_ALLOWED" });
  if (input.occurredAtMs > input.nowMs) return err({ code: "DATE_IN_FUTURE" });
  return ok(input.occurredAtMs);
}
