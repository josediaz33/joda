import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { CSRF_COOKIE_NAME, CSRF_HEADER_NAME } from "@joda/contracts";
import type { FastifyReply, FastifyRequest, RequestPayload } from "fastify";
import { appError } from "../../middleware/errorMapper.js";

// Token CSRF de doble envío (WP-C26, docs/security-spec.md §5, fila «CSRF»):
// la API deja un token aleatorio en una cookie que el admin SÍ puede leer
// (no httpOnly) y exige, en toda petición que no sea de lectura, que el mismo
// valor vuelva en la cabecera `X-CSRF-Token`. Un sitio ajeno puede hacer que
// el navegador mande la cookie, pero no puede leerla para copiarla en la
// cabecera.
//
// `__Host-` (igual que la de sesión, §4.1): Secure + Path=/ + sin Domain. Es
// lo que cierra la debilidad clásica del doble envío «ingenuo» — un subdominio
// o un intermediario HTTP no puede plantar su propio token en el host del
// admin. `SameSite=Strict` además: la cookie ni siquiera viaja en una
// petición iniciada desde otro sitio (docs/decisiones/WP-C26.md, D1).
export const CSRF_COOKIE = CSRF_COOKIE_NAME;
export const CSRF_HEADER = CSRF_HEADER_NAME;

const CSRF_COOKIE_OPTIONS = {
  httpOnly: false,
  secure: true,
  sameSite: "strict",
  path: "/",
} as const;

/** 32 bytes en base64url: 43 caracteres. Cualquier otra forma no es un token nuestro. */
const CSRF_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

// Métodos que no cambian estado (RFC 9110 §9.2.1). Todo lo demás —POST de
// tRPC (las mutaciones), la subida multipart de medios y cualquier ruta nueva—
// exige el token: la lista es de lo permitido, no de lo prohibido.
const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

// Igual para todo procedimiento EXISTENTE, haya o no sesión: corre antes de
// resolver la sesión y no revela permisos, que es lo que la regla del 404
// (docs/api-conventions.md §4.3) oculta (docs/decisiones/WP-C26.md, fila 3).
// No es uniforme con lo inexistente: en tRPC, un procedimiento que no existe da
// el 404 de tRPC antes de llegar a `createContext` (la existencia de los
// procedimientos no es secreta: el admin los lista en su código). Fuera de
// tRPC, una ruta inexistente sí recibe este 403, porque el gancho corre antes.
export const CSRF_REJECTED_ERROR = appError(
  "FORBIDDEN_CSRF",
  403,
  "La solicitud no pasó la verificación de seguridad. Recargá la página e intentá de nuevo.",
);

export function generateCsrfToken(): string {
  return randomBytes(32).toString("base64url");
}

function readCookieToken(req: FastifyRequest): string | null {
  const value = req.cookies[CSRF_COOKIE];
  return typeof value === "string" && CSRF_TOKEN_PATTERN.test(value) ? value : null;
}

function readHeaderToken(req: FastifyRequest): string | null {
  // Una cabecera repetida llega como arreglo: se rechaza en vez de elegir una.
  const value = req.headers[CSRF_HEADER];
  return typeof value === "string" && CSRF_TOKEN_PATTERN.test(value) ? value : null;
}

/**
 * Comparación en tiempo constante: se comparan los SHA-256 de ambos valores
 * (siempre 32 bytes), así `timingSafeEqual` nunca corta por largo distinto y el
 * tiempo no depende de cuántos caracteres coinciden.
 */
export function csrfTokensMatch(a: string, b: string): boolean {
  const digestA = createHash("sha256").update(a).digest();
  const digestB = createHash("sha256").update(b).digest();
  return timingSafeEqual(digestA, digestB);
}

export function isSafeMethod(method: string): boolean {
  return SAFE_METHODS.has(method.toUpperCase());
}

/** `true` si la petición puede seguir: es de lectura, o trae cookie y cabecera iguales. */
export function isCsrfRequestValid(req: FastifyRequest): boolean {
  if (isSafeMethod(req.method)) return true;
  const cookieToken = readCookieToken(req);
  const headerToken = readHeaderToken(req);
  if (cookieToken === null || headerToken === null) return false;
  return csrfTokensMatch(cookieToken, headerToken);
}

/** La ruta comodín que registra el plugin de tRPC con `prefix: "/trpc"` (index.ts). */
export const TRPC_ROUTE = "/trpc/:path";

/**
 * Red para las rutas HTTP fuera de tRPC (hoy la subida de medios; mañana
 * cualquier otra): se registra en `buildServer` y rechaza toda escritura sin
 * token antes de que la ruta lea el cuerpo, la registre quien la registre. Las
 * de `/trpc` se validan en `createContext` (trpc/context.ts) para que el
 * rechazo llegue con la forma de error de tRPC —un arreglo si es un lote—,
 * que el cliente del admin sabe leer.
 */
export function rejectNonTrpcWriteWithoutCsrf(
  req: FastifyRequest,
  reply: FastifyReply,
  payload: RequestPayload,
  done: (err: Error | null, payload?: RequestPayload) => void,
): void {
  // Por la RUTA exacta que resolvió Fastify, no por la URL cruda ni por un
  // prefijo: solo se salta lo que de verdad va a pasar por `createContext`.
  if (req.routeOptions.url === TRPC_ROUTE || isCsrfRequestValid(req)) {
    done(null, payload);
    return;
  }
  issueCsrfCookieIfMissing(req, reply);
  // Se responde sin llamar a `done`: la petición termina acá.
  // Misma forma que docs/api-conventions.md §4.1 (la de modules/media/httpRoutes.ts).
  void reply.code(CSRF_REJECTED_ERROR.httpStatus).send({
    code: CSRF_REJECTED_ERROR.code,
    message: CSRF_REJECTED_ERROR.message,
    httpStatus: CSRF_REJECTED_ERROR.httpStatus,
    requestId: req.id,
  });
}

/**
 * Deja la cookie si la petición no trae una válida. Sin `Expires`: dura lo que
 * la sesión del navegador, y el admin la vuelve a recibir con la primera
 * consulta al recargar (`auth.session.current`). Corre ANTES de validar: un
 * rechazo por falta de token ya trae el token para el reintento.
 */
export function issueCsrfCookieIfMissing(
  req: FastifyRequest,
  res: FastifyReply,
  generate: () => string = generateCsrfToken,
): void {
  if (readCookieToken(req) !== null) return;
  res.setCookie(CSRF_COOKIE, generate(), CSRF_COOKIE_OPTIONS);
}
