import type { FastifyReply, FastifyRequest, FastifyServerOptions } from "fastify";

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

/** Opciones del logger de la API. `stream` solo lo pasan las pruebas, para leer lo que se registra. */
export function apiLoggerOptions(
  stream?: NodeJS.WritableStream,
): Exclude<FastifyServerOptions["logger"], boolean | undefined> {
  return {
    serializers: {
      req: (request: SerializableRequest) => serializeRequestForLog(request),
    },
    ...(stream ? { stream } : {}),
  };
}
