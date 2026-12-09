import { lotStatusSchema, serialStatusSchema } from "@joda/contracts";
import { CSRF_REJECTED_CODE, CSRF_RELOAD_MESSAGE } from "../../csrf";
import { appCodeOf } from "../decants/decantErrors";
import { isUncertainOutcome } from "./inventoryErrors";
import { LOT_STATUS_LABEL, SERIAL_STATUS_LABEL } from "./inventoryView";

// Errores de `inventory.serial.release` (WP-C21d) en español claro, para la inspección de relojes
// devueltos (WP-E08b). Cada 409 dice qué pasó y qué puede hacer quien inspecciona; nada de costos.

function detail(cause: unknown, key: string): unknown {
  if (typeof cause !== "object" || cause === null || !("data" in cause)) return undefined;
  const { data } = cause;
  if (typeof data !== "object" || data === null || !("details" in data)) return undefined;
  const { details } = data;
  if (typeof details !== "object" || details === null) return undefined;
  return (details as Record<string, unknown>)[key];
}

function unitStatusText(cause: unknown): string {
  const parsed = serialStatusSchema.safeParse(detail(cause, "status"));
  return parsed.success ? ` (ahora está «${SERIAL_STATUS_LABEL[parsed.data]}»)` : "";
}

function lotStatusText(cause: unknown): string {
  const parsed = lotStatusSchema.safeParse(detail(cause, "lotStatus"));
  return parsed.success ? ` (el lote está «${LOT_STATUS_LABEL[parsed.data]}»)` : "";
}

/** ¿El error dice que la cola que se ve quedó vieja? Entonces hay que releerla. */
export function isStaleReturnedUnitError(cause: unknown): boolean {
  const code = appCodeOf(cause);
  return code === "NOT_FOUND" || code === "CONFLICT_SERIAL_UNIT_NOT_RETURNED";
}

/** El mensaje que ve quien inspecciona cuando liberar una unidad devuelta falla. */
export function releaseErrorMessage(cause: unknown): string {
  switch (appCodeOf(cause)) {
    case CSRF_REJECTED_CODE:
      return CSRF_RELOAD_MESSAGE;
    case "CONFLICT_SERIAL_UNIT_NOT_RETURNED":
      return `Este reloj ya no está devuelto${unitStatusText(cause)}: otra persona lo inspeccionó antes. No se registró nada y la lista se actualizó.`;
    case "CONFLICT_SERIAL_LOT_NOT_AVAILABLE":
      return `Este reloj no puede volver a la venta porque su lote no está disponible${lotStatusText(cause)}. Elegí cuarentena, dañada o reacondicionada, o resolvé primero el estado del lote.`;
    case "NOT_FOUND":
      return "No se encontró el reloj: puede que ya no exista o que ya no tengas permiso para inspeccionarlo. La lista se actualizó.";
    case "FORBIDDEN_INSUFFICIENT_PERMISSION":
      return "Tu rol no puede inspeccionar relojes devueltos. Avisale al dueño o a un encargado.";
    default:
      break;
  }
  if (isUncertainOutcome(cause)) {
    return "No se pudo confirmar la inspección. Reintentá desde acá: es seguro, no se registra dos veces.";
  }
  return "No se pudo registrar la inspección. Intentá de nuevo.";
}
