import { CSRF_COOKIE_NAME, CSRF_HEADER_NAME } from "@joda/contracts";

// Token CSRF de doble envío (WP-C26, docs/security-spec.md §5). La API deja el
// token en una cookie legible (`__Host-joda_csrf`, no httpOnly) y exige que
// toda petición que escribe lo repita en la cabecera. Este archivo solo lo LEE
// y lo copia: nunca lo guarda en otro lado ni lo inventa.
//
// Requiere que el admin y la API compartan origen (`/trpc` y `/media/products`
// reenviados desde el host del admin): una cookie `__Host-` de otro host no se
// ve en `document.cookie` (docs/decisiones/WP-C26.md, fila 5).

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/** El `appCode` con el que la API rechaza una escritura sin token válido. */
export const CSRF_REJECTED_CODE = "FORBIDDEN_CSRF";

/** Lo que el admin muestra ante ese rechazo, en cualquier pantalla. */
export const CSRF_RELOAD_MESSAGE =
  "La solicitud no pasó la verificación de seguridad y no se registró nada. Recargá la página e intentá de nuevo.";

/**
 * Valor de la cookie CSRF en `document.cookie`, o `null` si no está. Sin decodificar: la API
 * emite base64url, que no lleva caracteres codificados, y la compara byte a byte con la cabecera.
 */
export function readCsrfToken(cookies: string = document.cookie): string | null {
  for (const part of cookies.split(";")) {
    const separator = part.indexOf("=");
    if (separator <= 0) continue;
    if (part.slice(0, separator).trim() !== CSRF_COOKIE_NAME) continue;
    const value = part.slice(separator + 1).trim();
    return value === "" ? null : value;
  }
  return null;
}

// Cualquier lectura de `/trpc` deja la cookie si falta; el admin hace esta al
// arrancar, así que en el uso normal nunca hace falta. Es el plan B si alguien
// borró las cookies con la pestaña abierta.
const SEED_URL = "/trpc/auth.session.current";

/**
 * `fetch` con la cookie de sesión y, si la petición escribe, la cabecera CSRF.
 * Sin token disponible la petición sale igual y la API la rechaza con un
 * mensaje claro: el cliente no decide qué es seguro, decide la API.
 */
export function createCsrfFetch(baseFetch: typeof fetch = (...args) => fetch(...args)) {
  // Dos escrituras simultáneas sin cookie comparten UNA lectura para pedirla.
  let seeding: Promise<void> | null = null;

  async function ensureCsrfToken(): Promise<string | null> {
    const existing = readCsrfToken();
    if (existing !== null) return existing;
    seeding ??= baseFetch(SEED_URL, { credentials: "include" })
      .then(() => undefined)
      .catch(() => undefined)
      .finally(() => {
        seeding = null;
      });
    await seeding;
    return readCsrfToken();
  }

  return async (input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> => {
    const method = (init.method ?? "GET").toUpperCase();
    const headers = new Headers(init.headers);
    if (!SAFE_METHODS.has(method)) {
      const token = await ensureCsrfToken();
      if (token !== null) headers.set(CSRF_HEADER_NAME, token);
    }
    return baseFetch(input, { ...init, headers, credentials: "include" });
  };
}
