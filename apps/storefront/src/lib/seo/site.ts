// Dirección pública del sitio (WP-S05). Sale de la variable `SITE_URL` en el build: de ahí las
// URL canónicas, las de Open Graph, el sitemap y robots.txt. Sin ella el build normal y el de CI
// usan una dirección reservada que no resuelve (`.invalid`), nunca una inventada que parezca real;
// el build de publicación (`STOREFRONT_ENFORCE_BUSINESS=1`) exige la variable (`config/enforce.ts`).

/** Dirección de relleno: el dominio `.invalid` no existe (RFC 2606), así no se indexa por error. */
export const DEFAULT_SITE_URL = "https://sitio-sin-configurar.invalid";

export const SITE_URL_VARIABLE = "SITE_URL";

/** Origen normalizado (sin barra final) o `null` si no es un `http(s)://dominio` válido y sin ruta. */
export function parseSiteUrl(value: string | undefined): string | null {
  const text = (value ?? "").trim();
  if (!text) return null;
  try {
    const url = new URL(text);
    const bareOrigin = url.pathname === "/" && !url.search && !url.hash;
    if ((url.protocol !== "https:" && url.protocol !== "http:") || !bareOrigin) return null;
    return url.origin;
  } catch {
    return null;
  }
}

/** Origen del sitio para metadata, sitemap y robots. */
export function siteUrl(env: Readonly<Record<string, string | undefined>> = process.env): string {
  return parseSiteUrl(env[SITE_URL_VARIABLE]) ?? DEFAULT_SITE_URL;
}

/** URL absoluta de una ruta del sitio (`/catalogo` → `https://…/catalogo`). */
export function absoluteUrl(
  path: string,
  env: Readonly<Record<string, string | undefined>> = process.env,
): string {
  return `${siteUrl(env)}${path.startsWith("/") ? path : `/${path}`}`;
}
