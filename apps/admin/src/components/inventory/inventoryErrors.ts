import type { QuantityUom } from "@joda/ui/format/quantity";
import { CSRF_REJECTED_CODE, CSRF_RELOAD_MESSAGE } from "../../csrf";
import { appCodeOf } from "../decants/decantErrors";
import { safeQuantity } from "./inventoryView";

// Errores de `inventory.*` en español claro (WP-E06). La API manda un `appCode` estable en
// `error.data` y un mensaje ya en español; acá se reescribe lo que la persona tiene que HACER
// distinto según el código, y para un conflicto de negocio sin texto propio se usa el de la API.

function detailsOf(cause: unknown): Record<string, unknown> | null {
  if (typeof cause !== "object" || cause === null || !("data" in cause)) return null;
  const { data } = cause;
  if (typeof data !== "object" || data === null || !("details" in data)) return null;
  const { details } = data;
  return typeof details === "object" && details !== null
    ? (details as Record<string, unknown>)
    : null;
}

function quantityDetail(
  details: Record<string, unknown> | null,
  key: string,
  uom: QuantityUom,
): string | null {
  const value = details?.[key];
  if (typeof value !== "number") return null;
  const text = safeQuantity(Math.abs(value), uom);
  return text === "—" ? null : text;
}

/** Errores que dicen que el lote que se ve quedó viejo: quien los recibe tiene que releerlo. */
const STALE_LOT_CODES = new Set([
  "NOT_FOUND",
  "CONFLICT_INSUFFICIENT_STOCK",
  "CONFLICT_LOT_NOT_OPENABLE",
  "CONFLICT_LOT_NOT_SEALED",
  "CONFLICT_LOT_RESERVED",
]);

export function isStaleLotError(cause: unknown): boolean {
  const code = appCodeOf(cause);
  return code !== null && STALE_LOT_CODES.has(code);
}

const FIXED_MESSAGES: Readonly<Record<string, string>> = {
  NOT_FOUND: "El lote no existe o ya no está disponible. La pantalla se actualizó.",
  CONFLICT_LOT_NOT_OPENABLE:
    "Este lote no se puede abrir: ya fue abierto o no está disponible. La pantalla se actualizó.",
  CONFLICT_LOT_NOT_SEALED:
    "Solo se puede abrir un lote de una variante sellada. Un tester o un artículo no se fracciona.",
  CONFLICT_LOT_RESERVED:
    "Este lote tiene una reserva vigente: abrirlo rompería una promesa sobre ese frasco. Esperá a que se libere o abrí otro lote.",
  CONFLICT_BULK_VARIANT_MISSING:
    "El producto no tiene una variante de granel. Creala en el catálogo antes de abrir un frasco.",
  CONFLICT_NOMINAL_VOLUME_MISSING:
    "El producto no tiene volumen nominal: no se puede calcular el granel del frasco. Cargalo en el catálogo.",
  VALIDATION_QTY_MUST_BE_INTEGER:
    "Este lote se mide en unidades enteras: la cantidad del ajuste no puede tener decimales.",
};

/** El mensaje que ve la persona cuando una acción de inventario falla. `uom` es la del lote (para los números del texto). */
export function inventoryErrorMessage(
  cause: unknown,
  fallback: string,
  context: { action: "adjust" | "open"; uom: QuantityUom },
): string {
  const code = appCodeOf(cause);
  if (code === CSRF_REJECTED_CODE) return CSRF_RELOAD_MESSAGE;
  if (code === "CONFLICT_INSUFFICIENT_STOCK") {
    if (context.action === "open") {
      return "No hay frascos para abrir: el lote no tiene saldo o los que quedan de esta variante están reservados. La pantalla se actualizó.";
    }
    const details = detailsOf(cause);
    const onHand = quantityDetail(details, "currentOnHand", context.uom);
    const qty = quantityDetail(details, "qty", context.uom);
    const numbers = onHand && qty ? ` (el lote tiene ${onHand} y pedís restar ${qty})` : "";
    return `El ajuste dejaría el saldo del lote en negativo${numbers}. No se registró nada: el saldo nunca es negativo.`;
  }
  if (code !== null && code in FIXED_MESSAGES) return FIXED_MESSAGES[code]!;
  const isBusinessCode =
    code !== null && (code.startsWith("CONFLICT_") || code.startsWith("VALIDATION_"));
  if (isBusinessCode && cause instanceof Error && cause.message) return cause.message;
  if (isUncertainOutcome(cause)) {
    return `${fallback} Reintentá desde acá: es seguro, no se duplica. Si cerrás este diálogo, revisá antes el historial del lote.`;
  }
  return fallback;
}

/** El error de LEER (saldo, historial, unidades): ahí un 404 es un lote que no existe o un permiso perdido. */
export function inventoryReadErrorMessage(cause: unknown, what: string): string {
  if (appCodeOf(cause) === "NOT_FOUND") {
    return `No se encontró ${what}: puede que no exista o que ya no tengas permiso para verlo.`;
  }
  return `No se pudo consultar ${what}. Intentá de nuevo.`;
}

/**
 * ¿No se sabe si la operación se registró? Un error de red, un 500 o una respuesta ilegible pueden
 * llegar DESPUÉS de que el servidor confirmó. Una validación, un conflicto conocido o un 404 dicen
 * que no se registró nada. En el primer caso hay que releer antes de decidir y reintentar con la
 * MISMA `Idempotency-Key` (docs/api-conventions.md §5).
 */
export function isUncertainOutcome(cause: unknown): boolean {
  const code = appCodeOf(cause);
  if (code === null) return true;
  if (code === "NOT_FOUND" || code === "BAD_REQUEST") return false;
  return !(code.startsWith("CONFLICT_") || code.startsWith("VALIDATION_"));
}
