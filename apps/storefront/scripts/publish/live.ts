// Verificación del sitio YA publicado (`pnpm storefront:verify-live https://<dominio>`, WP-S06).
// Lógica pura sobre un `fetch` inyectado. Cubre la parte automatizable de la checklist
// post-publicación; el pedido por WhatsApp y Search Console se prueban a mano (runbook).

export type LiveCheck = { ok: boolean; name: string; detail: string };

export type LiveFetch = (
  url: string,
  init?: { redirect?: "manual" | "follow" },
) => Promise<{
  status: number;
  headers: { get(name: string): string | null };
  text(): Promise<string>;
}>;

const MARKER = /\[\s*completar/i;
/** Tope de páginas del sitemap que se abren (el catálogo de temporada tiene ~120). */
const MAX_PAGES = 200;

function check(ok: boolean, name: string, detail: string): LiveCheck {
  return { ok, name, detail };
}

function canonicalOf(html: string): string | null {
  const tag = /<link[^>]+rel="canonical"[^>]*>/i.exec(html)?.[0];
  return tag ? (/href="([^"]*)"/i.exec(tag)?.[1] ?? null) : null;
}

export async function verifyLive(origin: string, get: LiveFetch): Promise<LiveCheck[]> {
  const checks: LiveCheck[] = [];
  const host = new URL(origin).host;

  // HTTPS: el http:// tiene que redirigir al https:// (Cloudflare: «Siempre usar HTTPS»).
  try {
    const plain = await get(`http://${host}/`, { redirect: "manual" });
    const location = plain.headers.get("location") ?? "";
    checks.push(
      check(
        plain.status >= 300 && plain.status < 400 && location.startsWith("https://"),
        "http:// redirige a https://",
        `estado ${plain.status}${location ? ` → ${location}` : ""}`,
      ),
    );
  } catch {
    checks.push(check(false, "http:// redirige a https://", "no se pudo consultar"));
  }

  const home = await get(`${origin}/`).catch(() => null);
  if (!home || home.status !== 200) {
    checks.push(check(false, "Inicio responde 200", `estado ${home?.status ?? "sin respuesta"}`));
    return checks;
  }
  const homeHtml = await home.text();
  checks.push(check(true, "Inicio responde 200 por HTTPS", origin));
  const canonical = canonicalOf(homeHtml);
  checks.push(
    check(
      canonical === `${origin}` || canonical === `${origin}/`,
      "Canónica del inicio = dominio real",
      canonical ?? "sin canónica",
    ),
  );
  checks.push(
    check(
      !MARKER.test(homeHtml) && !homeHtml.includes("muestra-"),
      "Inicio sin marcadores ni catálogo de muestra",
      "",
    ),
  );

  const csp = home.headers.get("content-security-policy") ?? "";
  checks.push(
    check(
      ["default-src 'self'", "frame-ancestors 'none'", "object-src 'none'"].every((part) =>
        csp.includes(part),
      ),
      "Cabecera Content-Security-Policy presente",
      csp ? "" : "falta (¿se subió public/_headers?)",
    ),
  );
  checks.push(
    check(
      (home.headers.get("x-content-type-options") ?? "").toLowerCase() === "nosniff",
      "Cabecera X-Content-Type-Options: nosniff",
      "",
    ),
  );
  const asset = /\/_next\/static\/[^"' )]+\.js/.exec(homeHtml)?.[0];
  const assetResponse = asset ? await get(`${origin}${asset}`).catch(() => null) : null;
  const assetCache = assetResponse?.headers.get("cache-control") ?? "";
  checks.push(
    check(
      assetResponse?.status === 200 &&
        /max-age=31536000/.test(assetCache) &&
        /immutable/.test(assetCache),
      "Los archivos de /_next/static llevan caché larga",
      assetResponse ? assetCache || "sin Cache-Control" : "no se encontró un archivo para probar",
    ),
  );

  const robots = await get(`${origin}/robots.txt`).catch(() => null);
  const robotsText = robots?.status === 200 ? await robots.text() : "";
  checks.push(
    check(
      robotsText.includes(`Sitemap: ${origin}/sitemap.xml`),
      "robots.txt apunta al sitemap del dominio real",
      robots ? `estado ${robots.status}` : "sin respuesta",
    ),
  );

  const sitemap = await get(`${origin}/sitemap.xml`).catch(() => null);
  const sitemapXml = sitemap?.status === 200 ? await sitemap.text() : "";
  const urls = [...sitemapXml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1] as string);
  checks.push(
    check(
      urls.length > 0 && urls.every((url) => url.startsWith(`${origin}/`) || url === origin),
      "sitemap.xml: todas las URL son del dominio real",
      `${urls.length} URL`,
    ),
  );

  const failures: string[] = [];
  for (const url of urls.slice(0, MAX_PAGES)) {
    const page = await get(url).catch(() => null);
    if (!page || page.status !== 200) {
      failures.push(`${url} (estado ${page?.status ?? "sin respuesta"})`);
      continue;
    }
    const html = await page.text();
    if (MARKER.test(html) || html.includes("muestra-"))
      failures.push(`${url} (marcador o muestra)`);
  }
  checks.push(
    check(
      urls.length > 0 && failures.length === 0,
      `Las páginas del sitemap responden 200 y están limpias (${Math.min(urls.length, MAX_PAGES)} revisadas)`,
      failures.slice(0, 5).join("; "),
    ),
  );

  const order = await get(`${origin}/pedido`).catch(() => null);
  const orderHtml = order?.status === 200 ? await order.text() : "";
  checks.push(
    check(
      /<meta[^>]+name="robots"[^>]+content="[^"]*noindex/i.test(orderHtml),
      "/pedido responde 200 y lleva noindex",
      order ? `estado ${order.status}` : "sin respuesta",
    ),
  );

  const exposed: string[] = [];
  for (const path of [
    "/.env",
    "/.git/config",
    "/snapshot-20261217.json",
    "/snapshot.json",
    "/catalog.json",
  ]) {
    const response = await get(`${origin}${path}`).catch(() => null);
    if (response && response.status !== 404) exposed.push(`${path} (estado ${response.status})`);
  }
  checks.push(
    check(
      exposed.length === 0,
      "Archivos internos (.env, snapshot, catálogo crudo) no se sirven",
      exposed.join("; "),
    ),
  );

  const missing = await get(`${origin}/esta-pagina-no-existe-joda`).catch(() => null);
  checks.push(
    check(
      missing?.status === 404,
      "Una página inexistente responde 404",
      `estado ${missing?.status ?? "sin respuesta"}`,
    ),
  );
  return checks;
}

export function formatLive(checks: readonly LiveCheck[]): string {
  return checks
    .map(
      (item) =>
        `${item.ok ? "OK    " : "FALLA "} ${item.name}${item.detail ? ` — ${item.detail}` : ""}`,
    )
    .join("\n");
}
