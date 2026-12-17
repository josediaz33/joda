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

/** Sufijos y nombres reservados (RFC 2606/6761) que nunca son un dominio real. */
const RESERVED_HOST =
  /(^|\.)(localhost|local|invalid|test|example|internal)$|^example\.(com|org|net)$/;

/**
 * ¿El host sirve para publicar? No: `localhost`, direcciones IP, nombres sin punto ni los dominios
 * reservados (`.invalid`, `.test`, `.example`, `.local`…), entre ellos el de relleno
 * `DEFAULT_SITE_URL`. Es lo que separa una dirección real de una que apunta a ninguna parte.
 */
export function isPublicHostname(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, "");
  if (!host.includes(".") || host.startsWith("[")) return false;
  if (/^\d+(\.\d+){3}$/.test(host)) return false;
  return !RESERVED_HOST.test(host);
}

/** `SITE_URL` apta para publicar: `https://`, origen sin ruta y host público; si no, `null`. */
export function publishableSiteUrl(value: string | undefined): string | null {
  const origin = parseSiteUrl(value);
  if (!origin?.startsWith("https://")) return null;
  return isPublicHostname(new URL(origin).hostname) ? origin : null;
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
