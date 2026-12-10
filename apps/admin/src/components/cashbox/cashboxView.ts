import { formatMoneyMinor } from "@joda/ui/format/money";
import { parseFxText, parseMinorText } from "../purchasing/purchasingView";
import { CSRF_REJECTED_CODE, CSRF_RELOAD_MESSAGE } from "../../csrf";
import { appCodeOf } from "../decants/decantErrors";
import { isUncertainOutcome } from "../inventory/inventoryErrors";

// Caja y arqueo en el admin (WP-E10, parte de caja; RN-CAJ-01…04). Solo presenta y arma lo que la
// API espera: el esperado y la diferencia que valen son los que calcula la API (y vuelve a comprobar
// la base); la vista previa de la diferencia es una resta para que quien cuenta vea antes de cerrar.

export type CashCurrency = "PYG" | "USD";

/** Un importe escrito por una persona («150.000», «190,50») en la unidad menor de su moneda. */
export function parseCashAmount(text: string, currency: CashCurrency): string | null {
  return parseMinorText(text, currency);
}

/** Un tipo de cambio escrito por una persona («7.300», «7.312,5»), como el string del contrato. */
export function parseCashFxRate(text: string): string | null {
  return parseFxText(text);
}

export function money(minor: string, currency: CashCurrency): string {
  return formatMoneyMinor(minor, currency);
}

/** «Gs. 5.000 de faltante», «USD 5,00 de sobrante» o «sin diferencia» (el signo lo dice la palabra). */
export function differenceText(minor: string, currency: CashCurrency): string {
  const value = BigInt(minor);
  if (value === 0n) return "sin diferencia";
  const magnitude = (value < 0n ? -value : value).toString();
  return `${money(magnitude, currency)} de ${value < 0n ? "faltante" : "sobrante"}`;
}

/** Contado − esperado, para la vista previa del arqueo; `null` si lo contado no es un importe. */
export function previewDifference(counted: string | null, expected: string): string | null {
  return counted === null ? null : (BigInt(counted) - BigInt(expected)).toString();
}

const FIXED_MESSAGES: Readonly<Record<string, string>> = {
  NOT_FOUND: "La caja no existe o ya no tenés permiso para verla. La pantalla se actualizó.",
  FORBIDDEN_INSUFFICIENT_PERMISSION: "Tu rol puede ver la caja pero no registrar en ella.",
};

/** Errores que dicen que lo que se ve quedó viejo: la pantalla tiene que releer la caja. */
const STALE_CODES = new Set([
  "NOT_FOUND",
  "CONFLICT_CASH_SESSION_CLOSED",
  "CONFLICT_CASH_SESSION_ALREADY_OPEN",
  "CONFLICT_INSUFFICIENT_CASH",
  // La apertura o el arqueo vieron un efectivo viejo: releerlo muestra los campos que faltan.
  "VALIDATION_CASH_OPENING_NOTE_REQUIRED",
  "VALIDATION_FX_RATE_REQUIRED",
  "VALIDATION_FX_RATE_NOT_ALLOWED",
]);

export function isStaleCashError(cause: unknown): boolean {
  const code = appCodeOf(cause);
  return code !== null && STALE_CODES.has(code);
}

/**
 * El mensaje de una acción de caja. Las tres llevan `Idempotency-Key`: si no se sabe si llegó,
 * reintentar desde acá es seguro. Los conflictos y validaciones de negocio llegan de la API en
 * español y se muestran tal cual.
 */
export function cashErrorMessage(cause: unknown, fallback: string): string {
  const code = appCodeOf(cause);
  if (code === CSRF_REJECTED_CODE) return CSRF_RELOAD_MESSAGE;
  if (code !== null && code in FIXED_MESSAGES) return FIXED_MESSAGES[code]!;
  const isBusinessCode =
    code !== null && (code.startsWith("CONFLICT_") || code.startsWith("VALIDATION_"));
  if (isBusinessCode && cause instanceof Error && cause.message) return cause.message;
  if (isUncertainOutcome(cause)) {
    return `${fallback} No sabemos si llegó: reintentá desde acá, que es seguro y no se duplica.`;
  }
  return fallback;
}

export function cashReadErrorMessage(cause: unknown): string {
  if (appCodeOf(cause) === "NOT_FOUND") {
    return "No se pudo consultar la caja: ya no tenés permiso para verla.";
  }
  return "No se pudo consultar la caja. Intentá de nuevo.";
}
