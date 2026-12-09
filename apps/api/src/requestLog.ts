import { randomUUID } from "node:crypto";
import {
  LogController,
  type FastifyReply,
  type FastifyRequest,
  type FastifyServerOptions,
} from "fastify";
import { serializeErrorForLog } from "./errorLog.js";
import { redactLogObject, safeLogArguments } from "./logRedaction.js";

// docs/security-spec.md §9: las bitácoras no llevan datos personales. Una consulta de tRPC
// viaja por GET con su entrada en el query string (`?input=…`): el texto que se busca en
// `sales.customer.search` (un nombre, un documento) terminaría en el log de cada petición si
// se registrara la URL completa, que es lo que hace el serializador por defecto de Fastify.
// Este registra la ruta SIN el query string, para todas las rutas.

/**
 * Lo que el log de una petición dice de ella: método, ruta sin query string y host. Sin la IP ni el
 * puerto de origen (WP-C25, decisión en docs/decisiones/WP-C25.md): la IP es un dato personal y la
 * bitácora no lleva más que el id del actor (security-spec §9). `audit_log` sí la guarda (§7).
 */
export interface LoggedRequest {
  readonly [key: string]: unknown;
  readonly method: string | undefined;
  readonly url: string;
  readonly host: string | undefined;
}

interface SerializableRequest {
  readonly method?: string;
  readonly url?: string;
  readonly host?: string;
}

/** La ruta de la petición sin el query string (ni el fragmento, que no debería llegar). */
export function pathWithoutQuery(url: string): string {
  const end = url.search(/[?#]/);
  return end === -1 ? url : url.slice(0, end);
}

export function serializeRequestForLog(request: SerializableRequest): LoggedRequest {
  return {
    method: request.method,
    // Un objeto sin `url` (registrado a mano bajo `req`) no hace fallar la línea.
    url: typeof request.url === "string" ? pathWithoutQuery(request.url) : "",
    host: request.host,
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

// RNF-OBS-01 (WP-C25): toda petición lleva un identificador de correlación, un UUID que genera
// SIEMPRE el servidor: una cabecera `x-request-id` que llegue de afuera se ignora (decisión en
// docs/decisiones/WP-C25.md), así nadie elige el valor que termina en la bitácora y en
// `audit_log.request_id`. El id por defecto de Fastify («req-1», «req-2»…) se repetía entre
// procesos y reinicios: no servía para correlacionar.
export const REQUEST_ID_HEADER = "x-request-id";

/** Devuelve el id de la petición en la respuesta, para que quien llama lo cite al pedir soporte. */
export async function exposeRequestId(request: FastifyRequest, reply: FastifyReply): Promise<void> {
  reply.header(REQUEST_ID_HEADER, request.id);
}

// Un error que sale de `createContext` llega al `errorFormatter` de tRPC sin contexto: este
// símbolo le deja el id de la petición, para que `error.data.requestId` no salga en `null`.
const REQUEST_ID = Symbol("joda.requestId");

/** Deja el id de la petición colgado del error (propiedad no enumerable) y lo devuelve. */
export function attachRequestId<T>(error: T, requestId: string): T {
  if (typeof error === "object" && error !== null && !Object.isFrozen(error)) {
    Object.defineProperty(error, REQUEST_ID, {
      value: requestId,
      enumerable: false,
      writable: true,
      configurable: true,
    });
  }
  return error;
}

/** El id que `attachRequestId` dejó en el error o en su causa, si hay. */
export function requestIdAttachedTo(error: unknown): string | undefined {
  for (const candidate of [error, (error as { cause?: unknown } | null)?.cause]) {
    if (typeof candidate === "object" && candidate !== null && REQUEST_ID in candidate) {
      return (candidate as Record<symbol, string>)[REQUEST_ID];
    }
  }
  return undefined;
}

type LoggerOptions = Exclude<FastifyServerOptions["logger"], boolean | undefined>;

/** Opciones del logger de la API. `stream` solo lo pasan las pruebas, para leer lo que se registra. */
export function apiLoggerOptions(stream?: NodeJS.WritableStream): LoggerOptions {
  return {
    serializers: {
      req: (request: SerializableRequest) => serializeRequestForLog(request),
      err: (error: unknown) => serializeErrorForLog(error),
    },
    // Las claves sensibles se tachan a cualquier nivel y sin importar mayúsculas (logRedaction.ts).
    formatters: { log: redactLogObject },
    hooks: {
      // El mensaje de la línea, antes de que pino lo arme: sin query string y sin el mensaje
      // crudo de un error (logRedaction.ts, `safeLogArguments`).
      logMethod(args: unknown[], method: (...args: unknown[]) => void) {
        method.apply(this, safeLogArguments(args));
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
    genReqId: () => randomUUID(),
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
