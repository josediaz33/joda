import { CSRF_REJECTED_CODE, CSRF_RELOAD_MESSAGE } from "../../csrf";
import { appCodeOf } from "../decants/decantErrors";
import { isUncertainOutcome } from "../inventory/inventoryErrors";

// Errores de `market.*` (órdenes, recepciones y sourcing) en español claro (WP-E09). La API manda un
// `appCode` estable y un mensaje ya en español; acá se reescribe lo que la persona tiene que HACER
// distinto según el código, y para cualquier otro conflicto o validación se usa el texto de la API.

const FIXED_MESSAGES: Readonly<Record<string, string>> = {
  NOT_FOUND: "No existe o ya no está disponible para tu rol. La pantalla se actualizó.",
  FORBIDDEN_INSUFFICIENT_PERMISSION: "Tu rol no tiene permiso para esta acción.",
  CONFLICT_INVALID_TRANSITION:
    "La orden ya no está en el estado esperado: otra persona pudo cambiarla. La pantalla se actualizó.",
  CONFLICT_RECEIPT_NOT_DRAFT:
    "La recepción ya fue contabilizada o cancelada por otra persona. La pantalla se actualizó.",
  CONFLICT_RECEIPT_LINE_VARIANT:
    "Una línea de la recepción no corresponde al producto de la orden. Cancelá este borrador y cargá la recepción de nuevo.",
  CONFLICT_ORDER_NOT_RECEIVABLE:
    "La orden no está enviada al proveedor: solo se recibe una orden enviada o recibida en parte.",
  CONFLICT_RECEIPT_CODE_EXISTS: "Ya existe una recepción con ese código: usá otro.",
  CONFLICT_SCENARIO_ALREADY_CONVERTED:
    "Este escenario ya se convirtió en una orden de compra. La pantalla se actualizó.",
  CONFLICT_SCENARIO_SUPPLIER_MISMATCH:
    "Las líneas elegidas tienen precios de otro proveedor: elegí el proveedor de esas líneas.",
  CONFLICT_PURCHASE_ORDER_CODE: "Ya existe una orden de compra con ese código: usá otro.",
  VALIDATION_SCENARIO_LABEL_REQUIRED:
    "El escenario compara más de una alternativa: elegí cuál convertir en orden.",
  VALIDATION_SCENARIO_MIXED_CURRENCY:
    "Una orden tiene una sola moneda y las líneas elegidas no la comparten: elegí una alternativa con una sola moneda.",
  VALIDATION_SCENARIO_MIXED_FX:
    "Una orden tiene un solo tipo de cambio estimado y las líneas elegidas asumieron valores distintos.",
  VALIDATION_SUPPLIER_UNAVAILABLE: "El proveedor elegido no está disponible o está inactivo.",
  VALIDATION_VARIANT_UNAVAILABLE: "Una de las variantes no existe o no está disponible.",
  CONFLICT_IDEMPOTENCY_KEY_REUSE:
    "Los datos cambiaron desde el primer intento. Cerrá el diálogo y volvé a empezar.",
};

/** Errores que dicen que lo que se ve quedó viejo: quien los recibe tiene que releerlo. */
const STALE_CODES = new Set([
  "NOT_FOUND",
  "CONFLICT_INVALID_TRANSITION",
  "CONFLICT_RECEIPT_NOT_DRAFT",
  "CONFLICT_SCENARIO_ALREADY_CONVERTED",
]);

export function isStalePurchasingError(cause: unknown): boolean {
  const code = appCodeOf(cause);
  return code !== null && STALE_CODES.has(code);
}

/**
 * `idempotent`: la acción lleva `Idempotency-Key` (contabilizar, convertir), así que reintentar con la
 * misma clave es seguro. Las demás no: ahí se pide revisar antes de repetir.
 */
export function purchasingErrorMessage(
  cause: unknown,
  fallback: string,
  idempotent = false,
): string {
  const code = appCodeOf(cause);
  if (code === CSRF_REJECTED_CODE) return CSRF_RELOAD_MESSAGE;
  if (code !== null && code in FIXED_MESSAGES) return FIXED_MESSAGES[code]!;
  const isBusinessCode =
    code !== null && (code.startsWith("CONFLICT_") || code.startsWith("VALIDATION_"));
  if (isBusinessCode && cause instanceof Error && cause.message) return cause.message;
  if (isUncertainOutcome(cause)) {
    return idempotent
      ? `${fallback} No sabemos si llegó: reintentá desde acá, que es seguro y no se duplica.`
      : `${fallback} No sabemos si llegó: revisá la lista antes de repetir la acción.`;
  }
  return fallback;
}

/** El error de LEER: ahí un 404 es algo que no existe o un permiso perdido. */
export function purchasingReadErrorMessage(cause: unknown, what: string): string {
  if (appCodeOf(cause) === "NOT_FOUND") {
    return `No se encontró ${what}: puede que no exista o que tu rol no pueda verlo.`;
  }
  return `No se pudo consultar ${what}. Intentá de nuevo.`;
}
