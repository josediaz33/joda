import { CSRF_REJECTED_CODE, CSRF_RELOAD_MESSAGE } from "../../csrf";
import { appCodeOf } from "../decants/decantErrors";
import { isUncertainOutcome } from "../inventory/inventoryErrors";

// Errores de `sales.*` en español claro (WP-E08). La API manda un `appCode` estable y un mensaje ya
// en español; acá se reescribe lo que la persona tiene que HACER distinto según el código, y para
// cualquier otro conflicto o validación de negocio se usa el texto de la API tal cual.

const FIXED_MESSAGES: Readonly<Record<string, string>> = {
  NOT_FOUND: "El pedido no existe o ya no está disponible. La pantalla se actualizó.",
  CONFLICT_INVALID_TRANSITION:
    "El pedido ya no está en el estado esperado: otra persona pudo cambiarlo. La pantalla se actualizó.",
  FORBIDDEN_INSUFFICIENT_PERMISSION: "Tu rol no tiene permiso para esta acción.",
  // WP-E08d · RN-VTA-01: el total que se vio no es el que calcula el servidor (un precio cambió).
  VALIDATION_TOTAL_MISMATCH:
    "Un precio cambió mientras armabas el pedido y el total que viste ya no es el del sistema. Actualizamos el catálogo: revisá el total estimado nuevo y volvé a crear el pedido.",
};

/** Errores que dicen que lo que se ve quedó viejo: quien los recibe tiene que releerlo. */
const STALE_CODES = new Set(["NOT_FOUND", "CONFLICT_INVALID_TRANSITION"]);

export function isStaleSaleError(cause: unknown): boolean {
  const code = appCodeOf(cause);
  return code !== null && STALE_CODES.has(code);
}

/** WP-E08d: el total enviado no coincide con el del servidor; quien lo recibe tiene que releer el catálogo. */
export function isTotalMismatchError(cause: unknown): boolean {
  return appCodeOf(cause) === "VALIDATION_TOTAL_MISMATCH";
}

/**
 * `idempotent`: la acción lleva `Idempotency-Key` (confirmar, anular, señas), así que reintentar con la
 * misma clave es seguro. Las demás (reservar, cancelar, crear) no: ahí se pide revisar antes de repetir.
 */
export function saleErrorMessage(cause: unknown, fallback: string, idempotent = false): string {
  const code = appCodeOf(cause);
  if (code === CSRF_REJECTED_CODE) return CSRF_RELOAD_MESSAGE;
  if (code !== null && code in FIXED_MESSAGES) return FIXED_MESSAGES[code]!;
  const isBusinessCode =
    code !== null && (code.startsWith("CONFLICT_") || code.startsWith("VALIDATION_"));
  if (isBusinessCode && cause instanceof Error && cause.message) return cause.message;
  if (isUncertainOutcome(cause)) {
    return idempotent
      ? `${fallback} No sabemos si llegó: reintentá desde acá, que es seguro y no se duplica.`
      : `${fallback} No sabemos si llegó: revisá el pedido antes de repetir la acción.`;
  }
  return fallback;
}

/**
 * Para los diálogos que mueven plata: la clave de reintento vive en el diálogo, así que tras un
 * resultado incierto se avisa que, si se cierra, hay que revisar antes de repetir.
 */
export function saleDialogErrorMessage(cause: unknown, fallback: string): string {
  const message = saleErrorMessage(cause, fallback, true);
  return isUncertainOutcome(cause)
    ? `${message} Si cerrás este diálogo, revisá antes el pedido y sus señas.`
    : message;
}

/** El error de LEER (no el de una acción): ahí un 404 es un permiso perdido o un pedido que no existe. */
export function saleReadErrorMessage(cause: unknown, what: string): string {
  if (appCodeOf(cause) === "NOT_FOUND") {
    return `No se pudo consultar ${what}: no existe o ya no tenés permiso para verlo.`;
  }
  return `No se pudo consultar ${what}. Intentá de nuevo.`;
}
