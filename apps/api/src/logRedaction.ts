// Lo que la bitácora de la API tacha o reescribe antes de escribir una línea (WP-C25,
// docs/security-spec.md §9). Dos piezas, conectadas en requestLog.ts (`apiLoggerOptions`):
//
//   · `safeLogArguments` (gancho `logMethod` de pino): corre ANTES de que pino arme la línea.
//     Pino toma `err.message` como mensaje cuando la llamada no trae texto (`log.warn({ err })`,
//     `log.error(error)`), y Fastify pasa `error.message` tal cual en `defaultErrorLog` y
//     `writeHeadError`: ese mensaje puede llevar la URL con su query string
//     (`FST_ERR_REP_ALREADY_SENT`, reply.js) o el mensaje de PostgreSQL con el valor de una fila.
//     Acá el mensaje pasa a ser el ya saneado por `serializeErrorForLog`.
//   · `redactLogObject` (`formatters.log`): recorre el objeto de la línea (objetos planos y
//     arreglos, a cualquier profundidad acotada) y tacha las claves sensibles sin importar
//     mayúsculas; los `Error` que aparezcan bajo cualquier clave pasan por el serializador.
//
// Límites (lo que esto NO cubre): las vinculaciones de un logger hijo (`log.child({...})`) no pasan
// por `formatters.log`; los objetos que no son planos (instancias de clases) se dejan como están
// para sus serializadores (`req`, `res`); en un texto libre solo se reconoce una ruta que empieza
// con `/` (`scrubQueryStrings`). Quien registra algo nuevo sigue siendo responsable de no pasar
// datos personales.

import { scrubQueryStrings, serializeErrorForLog } from "./errorLog.js";

export const REDACTED = "[redactado]";

/**
 * Claves que nunca se escriben, comparadas en minúsculas. `code` es el del segundo factor (TOTP):
 * se tacha en cualquier objeto registrado, lo más restrictivo; el código de un error sale por el
 * serializador de errores, que no pasa por acá.
 */
const SENSITIVE_KEYS: ReadonlySet<string> = new Set([
  "cookie",
  "set-cookie",
  "authorization",
  "proxy-authorization",
  "x-csrf-token",
  "csrftoken",
  "password",
  "secret",
  "mfasecret",
  "otpauthuri",
  "code",
  "totpcode",
  "token",
  "accesstoken",
  "refreshtoken",
]);

/** Claves que tienen su propio serializador (requestLog.ts): se dejan para él. */
const SERIALIZED_KEYS: ReadonlySet<string> = new Set(["err", "req", "res"]);

const MAX_DEPTH = 8;

export function isSensitiveLogKey(key: string): boolean {
  return SENSITIVE_KEYS.has(key.toLowerCase());
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null) return false;
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function redactValue(value: unknown, depth: number, seen: WeakSet<object>): unknown {
  if (value instanceof Error) return serializeErrorForLog(value);
  if (typeof value === "string") return scrubQueryStrings(value);
  if (!Array.isArray(value) && !isPlainObject(value)) return value;
  if (seen.has(value)) return "[circular]";
  if (depth >= MAX_DEPTH) return "[demasiado profundo]";
  seen.add(value);
  if (Array.isArray(value)) return value.map((item) => redactValue(item, depth + 1, seen));
  const result: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) {
    result[key] = isSensitiveLogKey(key) ? REDACTED : redactValue(item, depth + 1, seen);
  }
  return result;
}

/** `formatters.log`: el objeto de la línea, con las claves sensibles tachadas a cualquier nivel. */
export function redactLogObject(object: Record<string, unknown>): Record<string, unknown> {
  const seen = new WeakSet<object>([object]);
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(object)) {
    if (isSensitiveLogKey(key)) result[key] = REDACTED;
    else if (SERIALIZED_KEYS.has(key)) result[key] = value;
    else result[key] = redactValue(value, 1, seen);
  }
  return result;
}

function errorInside(first: unknown): unknown {
  if (first instanceof Error) return first;
  if (typeof first === "object" && first !== null && "err" in first) {
    return (first as { err: unknown }).err;
  }
  return undefined;
}

function rawMessageOf(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  const message = (error as { message?: unknown }).message;
  return typeof message === "string" ? message : undefined;
}

/**
 * El gancho `logMethod`: los argumentos de una llamada al logger, listos para que pino los escriba.
 * Con un error y sin texto, o con el texto igual al mensaje crudo del error, el mensaje de la línea
 * es el saneado (sin query string; sin el texto de la base). Todo texto pierde el query string.
 */
export function safeLogArguments(args: readonly unknown[]): unknown[] {
  const [first, second, ...rest] = args;
  const error = errorInside(first);
  if (error === undefined) {
    return args.map((arg) => (typeof arg === "string" ? scrubQueryStrings(arg) : arg));
  }

  const object = first instanceof Error ? { err: first } : first;
  const hasText = typeof second === "string";
  const safeMessage = serializeErrorForLog(error).message;
  const message =
    !hasText || second === rawMessageOf(error) ? safeMessage : scrubQueryStrings(second);
  const remaining = hasText ? rest : [second, ...rest].filter((arg) => arg !== undefined);
  return [
    object,
    message,
    ...remaining.map((arg) => (typeof arg === "string" ? scrubQueryStrings(arg) : arg)),
  ];
}
