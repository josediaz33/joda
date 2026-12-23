// Corte del build de producción por textos de negocio sin completar (WP-S04,
// ADR-027). Es lógica pura: la llaman `next.config.ts` (build) y
// `scripts/check-business.ts` (`pnpm storefront:business-check`).
import {
  business,
  findPendingMarkers,
  instagramHref,
  unauthorizedClaims,
  whatsappDigits,
  type BusinessConfig,
} from "./business";
import { SITE_URL_VARIABLE, publishableSiteUrl } from "../lib/seo/site";

/** Variable que activa el corte. `pnpm storefront:publish` (WP-S06) la pone en `1`. */
export const ENFORCE_FLAG = "STOREFRONT_ENFORCE_BUSINESS";

/** Archivo donde se completan los valores (ruta desde la raíz del repo). */
export const BUSINESS_FILE = "apps/storefront/src/config/business.ts";

/**
 * Únicos campos que pueden quedar vacíos (`""`): la fila no se muestra. Todo lo
 * demás exige texto real. `cash.terms`: sin condiciones extra el efectivo no se
 * detalla; `instructions`: puede no existir.
 */
export const OPTIONAL_EMPTY_FIELDS: readonly string[] = [
  "payments.cash.terms",
  "payments.transfer.instructions",
];

export type BusinessProblem = {
  /** Ruta del campo dentro de `business` («payments.transfer.bank»). */
  path: string;
  kind: "pending" | "invalid";
  /** Lo que hay que completar o por qué el valor no sirve. */
  detail: string;
};

function leafStrings(value: unknown, path = ""): { path: string; value: string }[] {
  if (typeof value === "string") return [{ path, value }];
  if (Array.isArray(value)) {
    return value.flatMap((item, index) => leafStrings(item, `${path}.${index}`.replace(/^\./, "")));
  }
  if (value && typeof value === "object") {
    return Object.entries(value).flatMap(([key, item]) =>
      leafStrings(item, path ? `${path}.${key}` : key),
    );
  }
  return [];
}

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
    detail: String(valueAt(config, path))
      .replace(/\[\s*completar[^\]]*\]/i, "")
      .trim(),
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
  if (
    !pending.has("instagramHandle") &&
    !/^@[A-Za-z0-9._]{1,30}$/.test(config.instagramHandle.trim())
  ) {
    problems.push({
      path: "instagramHandle",
      kind: "invalid",
      detail: "tiene que ser el usuario con arroba (p. ej. @joda.parfums)",
    });
  }
  const reported = new Set(problems.map((problem) => problem.path));
  for (const leaf of leafStrings(config)) {
    if (
      leaf.value.trim() === "" &&
      !reported.has(leaf.path) &&
      !OPTIONAL_EMPTY_FIELDS.includes(leaf.path)
    ) {
      problems.push({ path: leaf.path, kind: "invalid", detail: "no puede quedar vacío" });
    }
  }
  if (config.deliveryZones.length === 0) {
    problems.push({
      path: "deliveryZones",
      kind: "invalid",
      detail: "falta al menos una zona de delivery",
    });
  }
  const zoneIds = config.deliveryZones.map((zone) => zone.id);
  if (new Set(zoneIds).size !== zoneIds.length) {
    problems.push({ path: "deliveryZones", kind: "invalid", detail: "hay zonas con id repetido" });
  }
  return problems;
}

/** Dígitos a partir de los cuales una secuencia se trata como cuenta, documento o teléfono. */
const SENSITIVE_DIGITS = 6;
/** Lo que puede ir entre dos dígitos de un mismo número, repetido las veces que sea. */
const SEPARATOR = String.raw`[\s\u200b.,_/\u00b7\u2022\u2219\u2212\u2010-\u2015-]`;
const DIGIT_RUN = new RegExp(String.raw`\d(?:${SEPARATOR}*\d)*`, "g");
/** Signo que, sin espacios, une dos dígitos en una misma cifra. */
const GLUE = String.raw`[.,_/\u00b7-]`;

/** Fechas («31.12.2026», «2026-12-31») y horarios («08.00-20.00»): no son cuentas. */
const DATE = String.raw`(?:(?:0?[1-9]|[12]\d|3[01])([./-])(?:0?[1-9]|1[0-2])\1(?:19|20)\d{2}|(?:19|20)\d{2}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01]))`;
const TIME = String.raw`(?:[01]?\d|2[0-4])\.[0-5]\d`;
const DATES_AND_SCHEDULES = new RegExp(
  String.raw`(?<!\d${GLUE}?)(?:${DATE}|${TIME}\s*[-\u2010-\u2015]\s*${TIME})(?!${GLUE}?\d)`,
  "g",
);

/** Importe redondo: «150.000», «1.500.000» o «150000» (termina en dos ceros). */
const AMOUNT = String.raw`(?:[1-9]\d{0,2}(?:\.\d{3})*\.\d00|[1-9]\d{0,7}00)`;
const CURRENCY_BEFORE = String.raw`(?:\bGs\.?|₲)\s*`;
const CURRENCY_AFTER = String.raw`\s*(?:Gs\b|₲|guaraníes\b)`;
const JOINER = String.raw`(?:\s*[-\u2010-\u2015]\s*|,\s+|\s+(?:y|o|a|hasta)\s+)`;
const AMOUNT_LIST = String.raw`${AMOUNT}(?:${JOINER}(?:${CURRENCY_BEFORE})?${AMOUNT})*`;
/** Uno o varios importes con la moneda delante o detrás («entre 100.000 y 150.000 Gs.»). */
const AMOUNTS = new RegExp(
  String.raw`${CURRENCY_BEFORE}${AMOUNT_LIST}(?!\s*\d|${GLUE}\d)|(?<!\d\s*|\d${GLUE})${AMOUNT_LIST}${CURRENCY_AFTER}`,
  "gi",
);
/** Si el texto habla de una cuenta o un documento, ningún número pasa por importe. */
const ACCOUNT_WORDS =
  /(?<!\p{L})(?:(?<!\ben )cuentas?|cta|c\.?\s?i|r\.?\s?u\.?\s?c|alias|c[eé]dula|documento)(?!\p{L})/iu;

/**
 * Heurística que SOLO detecta números escritos en cifras: un alias de texto (un nombre, un
 * correo) o un número escrito con letras no se ven y siguen dependiendo de la revisión.
 */
function looksLikeAccountData(text: string): boolean {
  let rest = text.replace(DATES_AND_SCHEDULES, "x");
  if (!ACCOUNT_WORDS.test(rest)) rest = rest.replace(AMOUNTS, "x");
  return (rest.match(DIGIT_RUN) ?? []).some(
    (run) => run.replace(/\D/g, "").length >= SENSITIVE_DIGITS,
  );
}

/**
 * Textos que parecen traer un número de cuenta, un documento o un teléfono usado como alias
 * (WP-S08): el repositorio y la web son públicos y esos datos se envían por WhatsApp. Solo
 * `whatsappNumber` puede llevar un número largo. El detalle no repite el valor.
 */
export function accountDataProblems(config: BusinessConfig = business): BusinessProblem[] {
  return leafStrings(config)
    .filter((leaf) => leaf.path !== "whatsappNumber" && looksLikeAccountData(leaf.value))
    .map((leaf) => ({
      path: leaf.path,
      kind: "invalid",
      detail:
        "parece un número de cuenta, documento o teléfono: esos datos se envían por WhatsApp, no van en la web ni en el repo. Si es un importe, escribilo redondo y con «Gs.» o «guaraníes», en un texto que no hable de cuenta, CI, RUC ni alias",
    }));
}

/**
 * Chequeo de publicación sobre la configuración REAL (lo usan `storefront:business-check`,
 * `storefront:publish` y el build con `STOREFRONT_ENFORCE_BUSINESS=1`; no es un test de CI):
 * `businessProblems` (sin marcadores, WhatsApp válido para wa.me, Instagram válido) más ningún
 * dato de cuenta a la vista (`accountDataProblems`) y ningún texto que afirme algo fuera de
 * `AUTHORIZED_CLAIMS`.
 */
export function publicationProblems(config: BusinessConfig = business): BusinessProblem[] {
  const problems = businessProblems(config);
  problems.push(...accountDataProblems(config));
  for (const leaf of leafStrings(config)) {
    const claims = unauthorizedClaims(leaf.value);
    if (claims.length > 0) {
      problems.push({
        path: leaf.path,
        kind: "invalid",
        detail: `afirma «${[...new Set(claims)].join("», «")}», que no está en AUTHORIZED_CLAIMS (business.ts)`,
      });
    }
  }
  return problems;
}

/**
 * La publicación exige la dirección pública del sitio (`SITE_URL`): sin ella las URL canónicas,
 * las de Open Graph, el sitemap y robots.txt apuntarían a la dirección de relleno (WP-S05). Tiene que
 * ser `https://`, un origen sin ruta y un dominio real: no `localhost`, IP, `.invalid`, `.test`,
 * `.example` ni la dirección de relleno.
 */
export function siteUrlProblems(
  env: Readonly<Record<string, string | undefined>> = process.env,
): BusinessProblem[] {
  if (publishableSiteUrl(env[SITE_URL_VARIABLE])) return [];
  const raw = (env[SITE_URL_VARIABLE] ?? "").trim();
  return [
    {
      path: SITE_URL_VARIABLE,
      kind: raw ? "invalid" : "pending",
      detail: raw
        ? "tiene que ser un origen https:// sin ruta y con un dominio real (no localhost, IP ni .invalid/.test/.example; p. ej. https://joda.com.py)"
        : "la dirección pública del sitio, https:// sin ruta (variable de entorno del build)",
    },
  ];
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

/** Valores que apagan el corte a propósito; cualquier otro no vacío y no reconocido se avisa. */
const OFF_VALUES = ["", "0", "false"];

function flagValue(env: Readonly<Record<string, string | undefined>>): string {
  return (env[ENFORCE_FLAG] ?? "").trim().toLowerCase();
}

/** ¿El entorno pide cortar el build si hay pendientes? Producción con la variable en `1` o `true`. */
export function isEnforced(env: Readonly<Record<string, string | undefined>>): boolean {
  const value = flagValue(env);
  return env.NODE_ENV === "production" && (value === "1" || value === "true");
}

/**
 * Lanza un error que lista los pendientes si el entorno es de producción con
 * `STOREFRONT_ENFORCE_BUSINESS=1` (o `true`). un error que lista los pendientes si el entorno es de producción con
 * `STOREFRONT_ENFORCE_BUSINESS=1`. En desarrollo y en el build de CI (sin la
 * variable) no hace nada: la tienda se revisa con los marcadores a la vista.
 */
export function assertBusinessComplete(
  env: Readonly<Record<string, string | undefined>>,
  config: BusinessConfig = business,
  warn: (message: string) => void = console.warn,
): void {
  const value = flagValue(env);
  if (!["1", "true", ...OFF_VALUES].includes(value)) {
    warn(
      `${ENFORCE_FLAG}="${env[ENFORCE_FLAG]}" no se reconoce: no corta el build. Usá 1 o true para exigir los datos de negocio.`,
    );
  }
  if (!isEnforced(env)) return;
  const problems = [...publicationProblems(config), ...siteUrlProblems(env)];
  if (problems.length > 0) throw new Error(formatBusinessReport(problems));
}
