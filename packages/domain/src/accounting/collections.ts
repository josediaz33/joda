// Cobros y señas a una cuenta (WP-T04, absorbe WP-C22b; docs/domain-rules.md RN-COB-01…09).
//
// Cobrar es registrar en una cuenta propia lo que el cliente pagó: entra el importe y, si el medio
// cobra comisión, sale la comisión (así la cuenta queda con el neto). Devolver es un egreso nuevo,
// no el inverso del cobro. Los efectivos pasan siempre por la caja: con la caja cerrada el cobro en
// efectivo se rechaza (decisión de José, RN-COB-02). Todo es en guaraníes y en cifras enteras: la
// comisión se redondea como todo guaraní (media unidad hacia arriba, RN-DIN-02) con aritmética de
// `bigint`, el espejo exacto de `app.round_pyg()` en la base (`0060_collections_to_accounts.sql`).
//
// Nada de asientos: contabilizar el cobro y la comisión es del motor de posteo (WP-H01).
import { Money } from "../shared/money.js";
import { InvalidMoneyAmountError } from "../shared/errors.js";
import { err, ok, type Result } from "../shared/result.js";

/** Espejo de `app.payment_method` menos `deposit_applied` (una seña aplicada no pasa por una cuenta). */
export const COLLECTION_METHODS = ["card", "transfer_sipap", "cash", "wallet", "other"] as const;
export type CollectionMethod = (typeof COLLECTION_METHODS)[number];

/** El QR es una tarjeta cobrada por QR: mismo medio, mismo proveedor de comisión (decisión provisional). */
export const COLLECTION_PROVIDERS = ["qr"] as const;
export type CollectionProvider = (typeof COLLECTION_PROVIDERS)[number];

/**
 * Comisión del medio cuando nadie la configuró, en puntos básicos (330 = 3,3 %). Es el valor del v2:
 * 3 % + IVA 10 % sobre la comisión. Espejo de `app.collection_fee_rate_for()` en la base.
 */
export const DEFAULT_COLLECTION_FEE_BP: Readonly<Record<CollectionMethod, number>> = {
  card: 330,
  transfer_sipap: 0,
  cash: 0,
  wallet: 0,
  other: 0,
};

/** Tope de la comisión configurable: el 10 %. Una tasa mal tipeada no se come el cobro. */
export const MAX_COLLECTION_FEE_BP = 1000;

/** Tope de un cobro, en guaraníes: el de una transferencia (mil billones), muy por debajo de un `bigint`. */
export const MAX_COLLECTION_PYG = 1_000_000_000_000_000n;

const BP_DENOMINATOR = 10_000n;

export type CollectionError =
  | { readonly code: "AMOUNT_NOT_POSITIVE" }
  | { readonly code: "AMOUNT_TOO_LARGE" }
  | { readonly code: "CURRENCY_NOT_PYG" }
  | { readonly code: "FEE_RATE_INVALID" }
  /** El proveedor (QR) solo existe sobre la tarjeta. */
  | { readonly code: "PROVIDER_NOT_ALLOWED" }
  /** El efectivo se cobra en la caja y la caja solo recibe efectivo. */
  | { readonly code: "CASH_ACCOUNT_MISMATCH" }
  /** La caja está cerrada: el efectivo no se cobra ni se devuelve. */
  | { readonly code: "CASH_CLOSED" }
  | { readonly code: "DATE_IN_FUTURE" }
  /** El efectivo entra en el momento: no se elige otra fecha. */
  | { readonly code: "CASH_DATE_NOT_ALLOWED" }
  | { readonly code: "REFUND_EXCEEDS_COLLECTED"; readonly remaining: Money };

/** La cuenta donde se cobra o de donde se devuelve: lo único que el dominio necesita saber de ella. */
export interface CollectionAccount {
  readonly currency: string;
  readonly isCashbox: boolean;
}

/** RN-COB-04 · comisión por defecto o la configurada, que tiene que estar entre 0 y el tope. */
export function checkFeeRate(rateBp: number): Result<number, CollectionError> {
  if (!Number.isInteger(rateBp) || rateBp < 0 || rateBp > MAX_COLLECTION_FEE_BP) {
    return err({ code: "FEE_RATE_INVALID" });
  }
  return ok(rateBp);
}

/** La tasa vigente de un medio: la configurada por el dueño o, sin configurar, la del v2. */
export function effectiveFeeRateBp(method: CollectionMethod, configured: number | null): number {
  return configured ?? DEFAULT_COLLECTION_FEE_BP[method];
}

/**
 * RN-COB-04 · la comisión de un cobro: `importe × tasa / 10 000`, media unidad hacia arriba. Todo en
 * `bigint`: ni el punto flotante ni `Math.round` tocan un importe (AGENTS.md, «Dinero»).
 */
export function collectionFee(amount: Money, rateBp: number): Money {
  if (!(amount.minor > 0n) || amount.currency !== "PYG") {
    throw new InvalidMoneyAmountError(
      "La comisión se calcula sobre un importe positivo en guaraníes.",
    );
  }
  const checked = checkFeeRate(rateBp);
  if (!checked.ok) throw new InvalidMoneyAmountError(`Tasa de comisión inválida: ${rateBp}.`);
  const scaled = amount.minor * BigInt(rateBp);
  return Money.pyg((scaled + BP_DENOMINATOR / 2n) / BP_DENOMINATOR);
}

export interface CollectionInput {
  readonly amount: Money;
  readonly method: CollectionMethod;
  readonly provider: CollectionProvider | null;
  /** La tasa vigente del medio (`effectiveFeeRateBp`). */
  readonly feeRateBp: number;
  readonly account: CollectionAccount;
  /** La sesión de caja abierta, o `null` si no hay. */
  readonly openSessionId: string | null;
  /** La fecha elegida (puede ser anterior, como en el v2), o `null` para ahora. Milisegundos. */
  readonly capturedAtMs: number | null;
  readonly nowMs: number;
}

export interface CollectionPlan {
  readonly method: CollectionMethod;
  readonly provider: CollectionProvider | null;
  readonly amount: Money;
  readonly feeRateBp: number;
  readonly fee: Money;
  /** Lo que la cuenta recibe: el cobro menos la comisión. */
  readonly net: Money;
  readonly capturedAtMs: number;
  /** La sesión de caja si la cuenta es la caja; `null` fuera de ella. */
  readonly sessionId: string | null;
}

/**
 * RN-COB-01…05 · decide un cobro: el importe es positivo y en guaraníes, el efectivo va a la caja
 * (y solo el efectivo), con la caja abierta y en el momento; los demás medios, a una cuenta que no sea
 * la caja y, si se elige, con fecha anterior (nunca futura). Calcula la comisión y el neto.
 */
export function planCollection(input: CollectionInput): Result<CollectionPlan, CollectionError> {
  const { amount, account } = input;
  if (amount.currency !== "PYG" || account.currency !== "PYG") {
    return err({ code: "CURRENCY_NOT_PYG" });
  }
  if (!(amount.minor > 0n)) return err({ code: "AMOUNT_NOT_POSITIVE" });
  if (amount.minor > MAX_COLLECTION_PYG) return err({ code: "AMOUNT_TOO_LARGE" });
  const rate = checkFeeRate(input.feeRateBp);
  if (!rate.ok) return rate;
  if (input.provider !== null && input.method !== "card") {
    return err({ code: "PROVIDER_NOT_ALLOWED" });
  }
  const isCash = input.method === "cash";
  if (account.isCashbox !== isCash) return err({ code: "CASH_ACCOUNT_MISMATCH" });
  if (isCash && input.openSessionId === null) return err({ code: "CASH_CLOSED" });
  if (isCash && input.capturedAtMs !== null) return err({ code: "CASH_DATE_NOT_ALLOWED" });
  if (input.capturedAtMs !== null && input.capturedAtMs > input.nowMs) {
    return err({ code: "DATE_IN_FUTURE" });
  }
  const fee = collectionFee(amount, input.feeRateBp);
  return ok({
    method: input.method,
    provider: input.provider,
    amount,
    feeRateBp: input.feeRateBp,
    fee,
    net: amount.minus(fee),
    capturedAtMs: input.capturedAtMs ?? input.nowMs,
    sessionId: isCash ? input.openSessionId : null,
  });
}

export interface CollectionRefundInput {
  /** Lo que se cobró. */
  readonly collected: Money;
  /** Lo que ya se devolvió de ese cobro. */
  readonly refunded: Money;
  readonly method: CollectionMethod;
  readonly amount: Money;
  /** La cuenta de donde sale la devolución: por defecto la del cobro. */
  readonly account: CollectionAccount;
  readonly openSessionId: string | null;
}

export interface CollectionRefundPlan {
  readonly amount: Money;
  /** La sesión de caja si la cuenta es la caja; `null` fuera de ella. */
  readonly sessionId: string | null;
}

/**
 * RN-COB-07 · devolver dinero al cliente: un egreso por un importe positivo, sin pasar de lo cobrado
 * menos lo ya devuelto. El efectivo se devuelve desde la caja (abierta) y los demás medios desde una
 * cuenta que no sea la caja. La comisión no se devuelve: la retuvo quien procesó el cobro.
 */
export function planCollectionRefund(
  input: CollectionRefundInput,
): Result<CollectionRefundPlan, CollectionError> {
  const { amount, account } = input;
  if (amount.currency !== "PYG" || account.currency !== "PYG") {
    return err({ code: "CURRENCY_NOT_PYG" });
  }
  if (!(amount.minor > 0n)) return err({ code: "AMOUNT_NOT_POSITIVE" });
  const remaining = input.collected.minus(input.refunded);
  if (amount.minor > remaining.minor) return err({ code: "REFUND_EXCEEDS_COLLECTED", remaining });
  const isCash = input.method === "cash";
  if (account.isCashbox !== isCash) return err({ code: "CASH_ACCOUNT_MISMATCH" });
  if (isCash && input.openSessionId === null) return err({ code: "CASH_CLOSED" });
  return ok({ amount, sessionId: isCash ? input.openSessionId : null });
}
