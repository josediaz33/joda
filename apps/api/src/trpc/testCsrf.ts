import type { FastifyInstance, InjectOptions, LightMyRequestResponse } from "fastify";
import { buildServer } from "../index.js";
import { CSRF_COOKIE, CSRF_HEADER, isSafeMethod } from "../modules/auth/csrf.js";

// Solo para pruebas (WP-C26). Las pruebas que arman la API con `buildServer`
// ejercitan casos de uso, no el transporte: este envoltorio hace que cada
// `app.inject` se comporte como el admin real —manda la cookie CSRF en toda
// petición y, si escribe, la misma en la cabecera—, en un solo lugar en vez de
// en cada llamada. La exigencia del servidor no se apaga: el token viaja de
// verdad y se valida igual. Las pruebas de rechazo (csrf.integration.test.ts)
// usan `buildServer` sin envolver.

/** Fijo y con la forma de un token real (43 caracteres base64url). */
export const TEST_CSRF_TOKEN = "prueba_csrf_".padEnd(43, "x");

type InjectArgument = InjectOptions | string;

function withCsrfOptions(options: InjectArgument): InjectOptions {
  const resolved: InjectOptions = typeof options === "string" ? { url: options } : options;
  const headers: Record<string, string | string[] | number | undefined> = {
    ...(resolved.headers ?? {}),
  };

  const cookiePair = `${CSRF_COOKIE}=${TEST_CSRF_TOKEN}`;
  const existing = headers.cookie;
  headers.cookie =
    typeof existing === "string" && existing.length > 0 ? `${existing}; ${cookiePair}` : cookiePair;

  if (!isSafeMethod(String(resolved.method ?? "GET")) && headers[CSRF_HEADER] === undefined) {
    headers[CSRF_HEADER] = TEST_CSRF_TOKEN;
  }

  return { ...resolved, headers };
}

/** Envuelve `app.inject` (la forma con opciones; la encadenada no se usa en estas pruebas). */
export function withCsrf<T extends FastifyInstance>(app: T): T {
  const original = app.inject.bind(app) as unknown as (
    options: InjectOptions,
  ) => Promise<LightMyRequestResponse>;
  const wrapped = (options: InjectArgument) => original(withCsrfOptions(options));
  (app as { inject: unknown }).inject = wrapped;
  return app;
}

/** `buildServer` con el envoltorio de arriba: mismo contrato, mismas validaciones. */
export function buildTestServer(...args: Parameters<typeof buildServer>): FastifyInstance {
  return withCsrf(buildServer(...args));
}
