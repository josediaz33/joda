// Corte del build de producción por textos de negocio sin completar (WP-S04,
// ADR-027). Es lógica pura: la llaman `next.config.ts` (build) y
// `scripts/check-business.ts` (`pnpm storefront:business-check`).
import {
  business,
  findPendingMarkers,
  instagramHref,
  whatsappDigits,
  type BusinessConfig,
} from "./business";

/** Variable que activa el corte. `pnpm storefront:publish` (WP-S06) la pone en `1`. */
export const ENFORCE_FLAG = "STOREFRONT_ENFORCE_BUSINESS";

/** Archivo donde se completan los valores (ruta desde la raíz del repo). */
export const BUSINESS_FILE = "apps/storefront/src/config/business.ts";

export type BusinessProblem = {
  /** Ruta del campo dentro de `business` («payments.transfer.alias»). */
  path: string;
  kind: "pending" | "invalid";
  /** Lo que hay que completar o por qué el valor no sirve. */
  detail: string;
};

function valueAt(config: unknown, path: string): unknown {
  return path
    .split(".")
    .reduce<unknown>(
      (current, key) =>
        current && typeof current === "object"
          ? (current as Record<string, unknown>)[key]
          : undefined,
      config,
    );
}

/** Todo lo que impide publicar: marcadores sin completar y valores que no sirven. */
export function businessProblems(config: BusinessConfig = business): BusinessProblem[] {
  const problems: BusinessProblem[] = findPendingMarkers(config).map((path) => ({
    path,
    kind: "pending",
    detail: String(valueAt(config, path)).replace("[COMPLETAR: José]", "").trim(),
  }));
  const pending = new Set(problems.map((problem) => problem.path));
  if (!pending.has("whatsappNumber") && whatsappDigits(config) === null) {
    problems.push({
      path: "whatsappNumber",
      kind: "invalid",
      detail: "no es un número internacional de 8 a 15 dígitos (p. ej. 595981123456)",
    });
  }
  if (!pending.has("instagramUrl") && instagramHref(config) === null) {
    problems.push({
      path: "instagramUrl",
      kind: "invalid",
      detail: "tiene que ser un enlace https:// a instagram.com",
    });
  }
  const zoneIds = config.deliveryZones.map((zone) => zone.id);
  if (new Set(zoneIds).size !== zoneIds.length) {
    problems.push({ path: "deliveryZones", kind: "invalid", detail: "hay zonas con id repetido" });
  }
  return problems;
}

export function formatBusinessReport(problems: readonly BusinessProblem[]): string {
  const lines = problems.map(
    (problem) =>
      `  - ${problem.path}: ${problem.kind === "pending" ? "completar" : "corregir"} ${problem.detail}`,
  );
  return [
    `Faltan ${problems.length} dato(s) de negocio en ${BUSINESS_FILE}:`,
    ...lines,
    "Checklist: docs/runbooks/storefront-textos-de-negocio.md",
  ].join("\n");
}

/** ¿El entorno pide cortar el build si hay pendientes? Solo producción con la variable en `1`. */
export function isEnforced(env: Readonly<Record<string, string | undefined>>): boolean {
  return env.NODE_ENV === "production" && env[ENFORCE_FLAG] === "1";
}

/**
 * Lanza un error que lista los pendientes si el entorno es de producción con
 * `STOREFRONT_ENFORCE_BUSINESS=1`. En desarrollo y en el build de CI (sin la
 * variable) no hace nada: la tienda se revisa con los marcadores a la vista.
 */
export function assertBusinessComplete(
  env: Readonly<Record<string, string | undefined>>,
  config: BusinessConfig = business,
): void {
  if (!isEnforced(env)) return;
  const problems = businessProblems(config);
  if (problems.length > 0) throw new Error(formatBusinessReport(problems));
}
