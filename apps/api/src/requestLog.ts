import type { FastifyServerOptions } from "fastify";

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
