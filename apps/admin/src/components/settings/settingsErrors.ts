import { CSRF_REJECTED_CODE, CSRF_RELOAD_MESSAGE } from "../../csrf";
import { appCodeOf } from "../decants/decantErrors";
import { isUncertainOutcome } from "../inventory/inventoryErrors";

// Errores de `settings.*` (usuarios y roles, WP-C24) en español claro. La API ya manda el mensaje
// en español para los conflictos de negocio (el último dueño, un rol de sistema, el par de lectura
// que falta): se muestra tal cual. Acá solo se fijan los que piden otra cosa a quien los recibe.

const FIXED_MESSAGES: Readonly<Record<string, string>> = {
  NOT_FOUND:
    "La persona o el rol ya no existen, o tu rol no puede verlos. La pantalla se actualizó.",
  FORBIDDEN_INSUFFICIENT_PERMISSION:
    "Tu rol no puede administrar usuarios. Pedíselo a quien es dueño del negocio.",
};

export function settingsErrorMessage(cause: unknown, fallback: string): string {
  const code = appCodeOf(cause);
  if (code === CSRF_REJECTED_CODE) return CSRF_RELOAD_MESSAGE;
  if (code !== null && code in FIXED_MESSAGES) return FIXED_MESSAGES[code]!;
  // Los dos rechazos del tope (la API explica por qué: solo un dueño toca a otro dueño, y nadie
  // concede permisos que no tiene) también llegan con su mensaje.
  const isBusinessCode =
    code !== null &&
    (code.startsWith("CONFLICT_") ||
      code.startsWith("VALIDATION_") ||
      code === "FORBIDDEN_OWNER_ONLY" ||
      code === "FORBIDDEN_PERMISSION_ESCALATION");
  if (isBusinessCode && cause instanceof Error && cause.message) return cause.message;
  if (isUncertainOutcome(cause)) {
    return `${fallback} No sabemos si llegó: revisá la lista antes de repetir la acción.`;
  }
  return fallback;
}

export function settingsReadErrorMessage(cause: unknown, what: string): string {
  if (appCodeOf(cause) === "NOT_FOUND") {
    return `No se encontró ${what}: puede que tu rol no pueda verlo.`;
  }
  return `No se pudo consultar ${what}. Intentá de nuevo.`;
}
