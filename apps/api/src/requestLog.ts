import { randomUUID } from "node:crypto";
import type { IncomingMessage } from "node:http";
import {
  LogController,
  type FastifyReply,
  type FastifyRequest,
  type FastifyServerOptions,
} from "fastify";
import { scrubQueryStrings, serializeErrorForLog } from "./errorLog.js";

// docs/security-spec.md §9: las bitácoras no llevan datos personales. Una consulta de tRPC
// viaja por GET con su entrada en el query string (`?input=…`): el texto que se busca en
// `sales.customer.search` (un nombre, un documento) terminaría en el log de cada petición si
// se registrara la URL completa, que es lo que hace el serializador por defecto de Fastify.
// Este registra la ruta SIN el query string, para todas las rutas.

/** Lo que el log de una petición dice de ella: método, ruta sin query string y de dónde vino. */
export interface LoggedRequest {
  readonly [key: string]: unknown;
  readonly method: string;
  readonly url: string;
  readonly host: string | undefined;
  readonly remoteAddress: string | undefined;
  readonly remotePort: number | undefined;
}

interface SerializableRequest {
  readonly method: string;
  readonly url: string;
  readonly host?: string;
  readonly ip?: string;
  readonly socket?: { readonly remotePort?: number };
}

/** La ruta de la petición sin el query string (ni el fragmento, que no debería llegar). */
export function pathWithoutQuery(url: string): string {
  const end = url.search(/[?#]/);
  return end === -1 ? url : url.slice(0, end);
}

export function serializeRequestForLog(request: SerializableRequest): LoggedRequest {
  return {
    method: request.method,
    url: pathWithoutQuery(request.url),
    host: request.host,
    remoteAddress: request.ip,
    remotePort: request.socket?.remotePort,
  };
}

/**
 * El 404 de una ruta que no existe, sin registrar la URL completa. El de Fastify por defecto
 * (`basic404`) escribe en el log «Route GET:<url> not found» con el query string, que puede llevar
 * el texto de una búsqueda (security-spec §9). Este registra la ruta sin el query string y responde
 * EXACTAMENTE lo mismo que el de Fastify (mismo código y mismo cuerpo).
 */
export function notFoundWithoutQuery(request: FastifyRequest, reply: FastifyReply): FastifyReply {
  const { method, url } = request.raw;
  request.log.info(`Route ${method ?? ""}:${pathWithoutQuery(url ?? "")} not found`);
  return reply.code(404).send({
    message: `Route ${method ?? ""}:${url ?? ""} not found`,
    error: "Not Found",
    statusCode: 404,
  });
}

// RNF-OBS-01 (WP-C25): toda petición lleva un identificador de correlación. Si llega en la cabecera
// (un proxy o el admin lo mandan) se usa, pero solo con un formato acotado: viaja a la bitácora, a
// `audit_log.request_id` y a la respuesta, así que nada de saltos de línea, espacios ni textos
// largos. Si no llega o no cumple, se genera un UUID. El id por defecto de Fastify («req-1»,
// «req-2»…) se repite entre procesos y reinicios: no sirve para correlacionar.
export const REQUEST_ID_HEADER = "x-request-id";
const EXTERNAL_REQUEST_ID = /^[A-Za-z0-9_-]{8,64}$/;

/** El id de la petición: el de la cabecera si cumple el formato, o uno nuevo. */
export function requestIdFor(
  headerValue: string | readonly string[] | undefined,
  newId: () => string = randomUUID,
): string {
  const value = typeof headerValue === "string" ? headerValue : undefined;
  return value !== undefined && EXTERNAL_REQUEST_ID.test(value) ? value : newId();
}

/** Devuelve el id de la petición en la respuesta, para que quien llama lo cite al pedir soporte. */
export async function exposeRequestId(request: FastifyRequest, reply: FastifyReply): Promise<void> {
  reply.header(REQUEST_ID_HEADER, request.id);
}

// Defensa de fondo (security-spec §9): hoy ningún serializador registra cabeceras, pero si alguien
// registra un objeto con ellas, la sesión, el token CSRF y las contraseñas salen tachados.
const REDACTED_PATHS = [
  "cookie",
  "authorization",
  '["x-csrf-token"]',
  '["set-cookie"]',
  "password",
  "*.cookie",
  "*.authorization",
  '*["x-csrf-token"]',
  '*["set-cookie"]',
  "*.password",
  "req.headers.cookie",
  "req.headers.authorization",
  'req.headers["x-csrf-token"]',
  'res.headers["set-cookie"]',
];
export const REDACTED = "[redactado]";

type LoggerOptions = Exclude<FastifyServerOptions["logger"], boolean | undefined>;

/** Opciones del logger de la API. `stream` solo lo pasan las pruebas, para leer lo que se registra. */
export function apiLoggerOptions(stream?: NodeJS.WritableStream): LoggerOptions {
  return {
    serializers: {
      req: (request: SerializableRequest) => serializeRequestForLog(request),
      err: (error: unknown) => serializeErrorForLog(error),
    },
    redact: { paths: REDACTED_PATHS, censor: REDACTED },
    hooks: {
      // Los mensajes de texto también pierden el query string: Fastify escribe la URL cruda en
      // algunos avisos (`reply.js`, «Reply was already sent … in the "<url>" route»).
      logMethod(args: unknown[], method: (...args: unknown[]) => void) {
        const scrubbed = args.map((arg) =>
          typeof arg === "string" ? scrubQueryStrings(arg) : arg,
        );
        method.apply(this, scrubbed);
      },
    },
    ...(stream ? { stream } : {}),
  };
}

/**
 * Lo que un servidor Fastify de la API (el principal y el de medios) necesita para que su
 * bitácora sea la misma: el logger de arriba, el id de correlación y su nombre en cada línea
 * (`requestId`, el mismo valor que `audit_log.request_id`: RNF-OBS-02).
 */
export function apiServerLogOptions(stream?: NodeJS.WritableStream) {
  return {
    logger: apiLoggerOptions(stream),
    requestIdHeader: false as const,
    logController: new LogController({ requestIdLogLabel: "requestId" }),
    genReqId: (request: IncomingMessage) => requestIdFor(request.headers[REQUEST_ID_HEADER]),
  } satisfies FastifyServerOptions;
}

interface LoggerWithChild {
  child(bindings: Record<string, unknown>): LoggerWithChild;
}

/**
 * RNF-OBS-02 (WP-C25): desde que la sesión se resuelve, cada línea de la bitácora de la petición
 * (los errores y el «request completed» incluidos) lleva quién la hizo y en qué tenant. Solo el id
 * del actor, nunca su nombre ni su correo (security-spec §9). La respuesta usa el mismo logger.
 */
export function bindActorToRequestLog<L extends LoggerWithChild>(
  request: { log: L },
  reply: { log: L },
  session: { readonly userId: string; readonly tenantId: string },
): void {
  request.log = request.log.child({ actorId: session.userId, tenantId: session.tenantId }) as L;
  reply.log = request.log;
}
