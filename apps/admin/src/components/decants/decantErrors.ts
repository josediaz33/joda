import { formatQuantity } from "@joda/ui/format/quantity";
import { CSRF_REJECTED_CODE, CSRF_RELOAD_MESSAGE } from "../../csrf";

// Errores de `inventory.decant.*` en español claro (WP-E07). La API manda un `appCode`
// estable en `error.data` (apps/api/src/trpc/trpc.ts, errorFormatter) y un mensaje ya en
// español; acá se reescribe lo que el operador tiene que HACER distinto según el código,
// y para cualquier otro código con mensaje de la API se usa ese mensaje tal cual.

interface ApiErrorData {
  readonly appCode?: unknown;
  readonly details?: unknown;
}

function dataOf(cause: unknown): ApiErrorData | null {
  if (typeof cause !== "object" || cause === null || !("data" in cause)) return null;
  const { data } = cause;
  return typeof data === "object" && data !== null ? (data as ApiErrorData) : null;
}

export function appCodeOf(cause: unknown): string | null {
  const code = dataOf(cause)?.appCode;
  return typeof code === "string" ? code : null;
}

function mlDetail(details: unknown, key: "required" | "available"): string | null {
  if (typeof details !== "object" || details === null || !(key in details)) return null;
  const value = (details as Record<string, unknown>)[key];
  try {
    return typeof value === "number" ? formatQuantity(value, "ml") : null;
  } catch {
    return null;
  }
}

const FIXED_MESSAGES: Readonly<Record<string, string>> = {
  CONFLICT_ORDER_NOT_STARTED:
    "La orden todavía no fue iniciada. Iniciala antes de ejecutarla. La cola se actualizó.",
  CONFLICT_INVALID_TRANSITION:
    "La orden ya no está en el estado esperado: otra persona pudo iniciarla, ejecutarla o cancelarla. La cola se actualizó.",
  CONFLICT_MISSING_BOM_COMPONENT:
    "Falta un insumo obligatorio de la receta (vial, atomizador, etiqueta). No se ejecutó nada y la orden sigue en curso hasta que haya stock.",
  CONFLICT_INSUFFICIENT_BOM_COMPONENT:
    "Falta stock de un insumo de la receta. No se ejecutó nada y la orden sigue en curso.",
  CONFLICT_BOM_COMPONENT_SPLIT_ACROSS_LOTS:
    "Un insumo alcanza en total pero está repartido entre varios lotes y ninguno cubre la orden. No se ejecutó nada y la orden sigue en curso.",
  CONFLICT_BOM_CHANGED: "La receta del decant cambió mientras se procesaba. Reintentá.",
  CONFLICT_SOURCE_LOT_NOT_DECANTABLE:
    "El frasco de origen ya no está abierto para fraccionar. La orden no se puede ejecutar mientras tanto.",
  NOT_FOUND: "La orden no existe o ya no está disponible. La cola se actualizó.",
};

/** Errores que dicen que la cola que se ve quedó vieja: quien los recibe tiene que releerla. */
const STALE_QUEUE_CODES = new Set([
  "CONFLICT_INVALID_TRANSITION",
  "CONFLICT_ORDER_NOT_STARTED",
  "NOT_FOUND",
]);

export function isStaleQueueError(cause: unknown): boolean {
  const code = appCodeOf(cause);
  return code !== null && STALE_QUEUE_CODES.has(code);
}

/** El error de LEER la cola (no el de una acción): ahí un 404 es un permiso perdido, no una orden vieja. */
export function decantReadErrorMessage(cause: unknown): string {
  if (appCodeOf(cause) === "NOT_FOUND") {
    return "No se pudo consultar la cola de fraccionamiento: puede que ya no tengas permiso para verla.";
  }
  return decantErrorMessage(cause, "No se pudo consultar la cola de fraccionamiento.");
}

/** El mensaje que ve el operador cuando una acción de fraccionamiento falla. */
export function decantErrorMessage(cause: unknown, fallback: string): string {
  const code = appCodeOf(cause);
  if (code === CSRF_REJECTED_CODE) return CSRF_RELOAD_MESSAGE;
  if (code === "CONFLICT_INSUFFICIENT_BULK_FOR_ACTUAL") {
    const details = dataOf(cause)?.details;
    const required = mlDetail(details, "required");
    const available = mlDetail(details, "available");
    const numbers = required && available ? ` (hacen falta ${required} y quedan ${available})` : "";
    return `La merma real que declaraste no cabe en el granel del frasco${numbers}. No se ejecutó nada y la orden sigue en curso: revisá la merma o resolvé el faltante antes de ejecutarla.`;
  }
  if (code === "CONFLICT_INSUFFICIENT_BULK") {
    return "El granel del frasco no alcanza para la orden completa (líquido más merma esperada).";
  }
  if (code !== null && code in FIXED_MESSAGES) return FIXED_MESSAGES[code]!;
  // Un conflicto o una validación de negocio de la API ya trae su mensaje en español. Los
  // códigos de tRPC (BAD_REQUEST trae el JSON de Zod en inglés), el error interno y lo que
  // no viene de la API (red caída, respuesta ilegible) usan el texto propio de la acción.
  const isBusinessCode =
    code !== null && (code.startsWith("CONFLICT_") || code.startsWith("VALIDATION_"));
  if (isBusinessCode && cause instanceof Error && cause.message) {
    return cause.message;
  }
  return fallback;
}
