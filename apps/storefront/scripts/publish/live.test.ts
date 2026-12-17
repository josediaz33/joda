import { describe, expect, it } from "vitest";
import { verifyLive, type LiveFetch } from "./live.ts";

// WP-S06: la verificación del sitio publicado se prueba contra un servidor simulado.
const ORIGIN = "https://joda.com.py";

type Page = { status?: number; body?: string; location?: string; headers?: Record<string, string> };

function site(pages: Record<string, Page>): LiveFetch {
  return async (url) => {
    const page = pages[url] ?? { status: 404, body: "" };
    return {
      status: page.status ?? 200,
      headers: {
        get: (name) =>
          name.toLowerCase() === "location"
            ? (page.location ?? null)
            : (page.headers?.[name.toLowerCase()] ?? null),
      },
      text: async () => page.body ?? "",
    };
  };
}

const HOME = `<html><head><link rel="canonical" href="${ORIGIN}"/><script src="/_next/static/chunks/a1.js"></script></head><body>ok</body></html>`;
const SECURE = {
  "content-security-policy": "default-src 'self'; object-src 'none'; frame-ancestors 'none'",
  "x-content-type-options": "nosniff",
};
const GOOD: Record<string, Page> = {
  "http://joda.com.py/": { status: 301, location: `${ORIGIN}/` },
  [`${ORIGIN}/`]: { body: HOME, headers: SECURE },
  [`${ORIGIN}/_next/static/chunks/a1.js`]: {
    headers: { "cache-control": "public, max-age=31536000, immutable" },
  },
  [`${ORIGIN}/robots.txt`]: { body: `User-Agent: *\nSitemap: ${ORIGIN}/sitemap.xml` },
  [`${ORIGIN}/sitemap.xml`]: {
    body: `<urlset><url><loc>${ORIGIN}</loc></url><url><loc>${ORIGIN}/catalogo</loc></url></urlset>`,
  },
  [ORIGIN]: { body: HOME },
  [`${ORIGIN}/catalogo`]: { body: "<html>catalogo</html>" },
  [`${ORIGIN}/pedido`]: { body: `<meta name="robots" content="noindex, nofollow"/>` },
};

describe("WP-S06 · verificación del sitio publicado", () => {
  it("un sitio correcto pasa todas las comprobaciones", async () => {
    const checks = await verifyLive(ORIGIN, site(GOOD));
    expect(checks.filter((item) => !item.ok)).toEqual([]);
    expect(checks.length).toBeGreaterThanOrEqual(8);
  });

  it("falla si http:// no redirige a https://", async () => {
    const checks = await verifyLive(
      ORIGIN,
      site({ ...GOOD, "http://joda.com.py/": { status: 200 } }),
    );
    expect(checks.find((item) => item.name.startsWith("http://"))?.ok).toBe(false);
  });

  it("falla si una página trae un marcador [COMPLETAR] o la muestra", async () => {
    const checks = await verifyLive(
      ORIGIN,
      site({ ...GOOD, [`${ORIGIN}/catalogo`]: { body: "<p>[COMPLETAR: José]</p>" } }),
    );
    expect(checks.some((item) => !item.ok && item.name.startsWith("Las páginas"))).toBe(true);
  });

  it("falla si el sitemap apunta a otro dominio", async () => {
    const checks = await verifyLive(
      ORIGIN,
      site({
        ...GOOD,
        [`${ORIGIN}/sitemap.xml`]: {
          body: "<urlset><url><loc>https://otro.invalid/</loc></url></urlset>",
        },
      }),
    );
    expect(checks.some((item) => !item.ok && item.name.startsWith("sitemap.xml"))).toBe(true);
  });

  it("falla si falta la CSP o la caché de los archivos con huella", async () => {
    const noCsp = await verifyLive(ORIGIN, site({ ...GOOD, [`${ORIGIN}/`]: { body: HOME } }));
    expect(noCsp.filter((item) => !item.ok).map((item) => item.name)).toEqual(
      expect.arrayContaining([
        "Cabecera Content-Security-Policy presente",
        "Cabecera X-Content-Type-Options: nosniff",
      ]),
    );
    const noCache = await verifyLive(
      ORIGIN,
      site({ ...GOOD, [`${ORIGIN}/_next/static/chunks/a1.js`]: {} }),
    );
    expect(noCache.some((item) => !item.ok && item.name.includes("caché larga"))).toBe(true);
  });

  it("falla si se sirve /.env o un snapshot", async () => {
    for (const path of ["/.env", "/snapshot-20261217.json"]) {
      const checks = await verifyLive(
        ORIGIN,
        site({ ...GOOD, [`${ORIGIN}${path}`]: { body: "x" } }),
      );
      expect(checks.some((item) => !item.ok && item.name.startsWith("Archivos internos"))).toBe(
        true,
      );
    }
  });

  it("se corta si el inicio no responde", async () => {
    const checks = await verifyLive(ORIGIN, site({ ...GOOD, [`${ORIGIN}/`]: { status: 522 } }));
    expect(checks.at(-1)?.ok).toBe(false);
  });
});
