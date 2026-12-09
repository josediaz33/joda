// Cómo un error entra en la bitácora (WP-C25, RNF-OBS-04 y docs/security-spec.md §9).
//
// El serializador de errores por defecto de pino copia TODAS las propiedades enumerables del
// error. Un error de PostgreSQL trae `detail` («Key (email)=(ana@…) already exists») y uno de
// Prisma trae en el mensaje los argumentos de la consulta («Invalid `prisma.x.create()`
// invocation: { data: { … } }»): las dos cosas pueden llevar datos personales a la bitácora. Este
// serializador registra una lista cerrada de campos: el tipo, el código, la restricción y la traza.
// El mensaje solo cuando el error no viene de la base; y sin query string (requestLog.ts).

import type { TRPCError } from "@trpc/server";
import { getHTTPStatusCodeFromError } from "@trpc/server/http";
import { isPgError, isPrismaKnownError } from "./middleware/errorMapper.js";

/** Lo que la bitácora dice de un error. Nunca `detail`, nunca los argumentos de una consulta. */
export interface LoggedError {
  readonly [key: string]: unknown;
  readonly type: string;
  readonly message: string;
  readonly code?: string;
  readonly constraint?: string;
  readonly stack: string;
  readonly cause?: LoggedError;
}

/** El mensaje de un error de la base no se registra: puede llevar datos (ver arriba). */
export const DATABASE_MESSAGE_OMITTED = "(mensaje omitido: error de la base de datos)";

/** Cuántos `cause` encadenados se siguen. Más que eso no aporta y un ciclo no debe colgar el log. */
const MAX_CAUSE_DEPTH = 3;

// Una ruta (empieza con `/`) seguida de `?` o `#`: se conserva la ruta y se corta el resto hasta
// el primer blanco o comilla doble (o el fin del texto). NO se corta en una comilla simple:
// «?input=O'Brien» es un query string entero. Una URL cruda no lleva blancos ni comillas dobles.
// Fastify y tRPC escriben URLs crudas en algunos mensajes (por ejemplo
// «Reply was already sent … in the "/trpc/x?input=…" route»).
const PATH_WITH_QUERY = /(\/[^\s?#"<>]*)[?#][^\s"]*/g;

/** Quita el query string (y el fragmento) de toda ruta que aparezca dentro de un texto libre. */
export function scrubQueryStrings(text: string): string {
  return text.replace(PATH_WITH_QUERY, "$1");
}

function isDatabaseError(error: unknown): boolean {
  if (isPgError(error) || isPrismaKnownError(error)) return true;
  if (typeof error !== "object" || error === null) return false;
  const name = (error as { name?: unknown }).name;
  // PrismaClientValidationError, PrismaClientUnknownRequestError, etc.: todos ponen datos de la
  // consulta en el mensaje. El `DatabaseError` real del driver `pg` trae `name: "error"` (no el de
  // su clase) y el SQLSTATE en `code`, que `isPgError` ya reconoce; el nombre cubre al que llegue
  // sin código.
  return (
    typeof name === "string" &&
    (name.startsWith("PrismaClient") || name === "DatabaseError" || name === "error")
  );
}

/** Solo los marcos de la traza (`at …`): el encabezado de `stack` repite el mensaje. */
function stackFrames(stack: string): string {
  return stack
    .split("\n")
    .filter((line) => /^\s+at /.test(line))
    .join("\n");
}

function readString(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

function serialize(error: unknown, depth: number): LoggedError {
  if (typeof error !== "object" || error === null) {
    // Algo que no es un objeto (`throw "texto"`): no se sabe qué trae, se registra solo el tipo.
    return { type: typeof error, message: "", stack: "" };
  }

  const candidate = error as {
    name?: unknown;
    message?: unknown;
    code?: unknown;
    constraint?: unknown;
    stack?: unknown;
    cause?: unknown;
    meta?: { code?: unknown };
  };
  const type =
    readString(candidate.name) ??
    (error.constructor === Object ? "Object" : (error.constructor?.name ?? "Object"));
  // Un TRPCError que envuelve un error de la base copia su mensaje: tampoco se registra.
  const fromDatabase = isDatabaseError(error) || isDatabaseError(candidate.cause);

  const message = readString(candidate.message);
  const code = readString(candidate.code);
  // Prisma P2010 (SQL crudo) deja el SQLSTATE en `meta.code`.
  const sqlState = readString(candidate.meta?.code);
  const constraint = readString(candidate.constraint);
  const stack = readString(candidate.stack);

  const cause =
    candidate.cause !== undefined && depth < MAX_CAUSE_DEPTH
      ? serialize(candidate.cause, depth + 1)
      : undefined;

  return {
    type,
    message: fromDatabase ? DATABASE_MESSAGE_OMITTED : scrubQueryStrings(message ?? ""),
    ...(code !== undefined ? { code: sqlState ? `${code}/${sqlState}` : code } : {}),
    ...(constraint !== undefined ? { constraint } : {}),
    stack: stack === undefined ? "" : fromDatabase ? stackFrames(stack) : scrubQueryStrings(stack),
    ...(cause !== undefined ? { cause } : {}),
  };
}

/** El serializador `err` de la bitácora de la API (y de todo `log.error(error)`, que pino pone en `err`). */
export function serializeErrorForLog(error: unknown): LoggedError {
  return serialize(error, 0);
}

interface ErrorLogger {
  error(details: Record<string, unknown>, message: string): void;
}

/**
 * RNF-OBS-04: un error no controlado se reporta con su traza y su contexto. Hoy el destino es la
 * bitácora estructurada (nivel `error`, con el `requestId`, el actor y el tenant que el logger de la
 * petición ya lleva); el sistema de seguimiento externo se conecta acá (WP-C25c).
 */
export function reportUnhandledError(
  logger: ErrorLogger,
  error: unknown,
  context: Readonly<Record<string, string | null | undefined>>,
): void {
  logger.error({ ...context, err: originalErrorOf(error) }, "error no controlado");
}

// Un error de la base que el mapeador traduce a un 500 («INTERNAL») llega a `onError` de tRPC con
// el `ApiError` genérico como causa: el SQLSTATE original se perdería. El middleware que traduce
// (trpc/trpc.ts, `catchDatabaseErrors`) lo deja colgado acá, en una propiedad que no se enumera ni
// viaja en la respuesta.
const ORIGINAL_ERROR = Symbol("joda.originalError");

/** Recuerda en `translated` el error crudo que lo originó, para reportarlo después. */
export function rememberOriginalError<T extends object>(translated: T, original: unknown): T {
  Object.defineProperty(translated, ORIGINAL_ERROR, { value: original, enumerable: false });
  return translated;
}

/** El error crudo que `rememberOriginalError` dejó, o el mismo error si no hay. */
export function originalErrorOf(error: unknown): unknown {
  if (typeof error !== "object" || error === null) return error;
  return ORIGINAL_ERROR in error ? (error as Record<symbol, unknown>)[ORIGINAL_ERROR] : error;
}

/**
 * El `onError` de tRPC (index.ts): todo error 5xx (INTERNAL_SERVER_ERROR, BAD_GATEWAY,
 * SERVICE_UNAVAILABLE, TIMEOUT…) es un error no controlado y se reporta con su traza, el
 * procedimiento y el id de la petición (el logger de `req` ya lo lleva, con el actor si hay
 * sesión). Los 4xx son respuestas previstas (404, 409, 400…) y no se reportan. Nunca la entrada del
 * procedimiento: puede traer datos personales (security-spec §9).
 */
export function reportInternalTrpcError(opts: {
  readonly error: TRPCError;
  readonly path: string | undefined;
  readonly type: string;
  readonly req: { readonly log: ErrorLogger };
}): void {
  if (getHTTPStatusCodeFromError(opts.error) < 500) return;
  reportUnhandledError(opts.req.log, opts.error, { procedure: opts.path ?? null, kind: opts.type });
}

/**
 * RNF-OBS-04: lo que escapa a todo manejador también se reporta, con la misma bitácora (y el mismo
 * serializador de errores, que no registra datos de la base). Es un monitor: no cambia lo que Node
 * hace después, que es terminar el proceso. Una promesa rechazada sin atrapar también pasa por acá
 * (`origin: "unhandledRejection"`: el modo por defecto de Node las convierte en excepción).
 */
export function reportProcessLevelErrors(
  logger: ErrorLogger,
  target: {
    on(
      event: "uncaughtExceptionMonitor",
      listener: (error: Error, origin: string) => void,
    ): unknown;
  },
): void {
  target.on("uncaughtExceptionMonitor", (error, origin) => {
    reportUnhandledError(logger, error, { origin });
  });
}
