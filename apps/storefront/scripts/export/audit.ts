// Auditoría del sitio exportado (`out/`, WP-S05, ADR-027). Es lógica pura sobre un mapa
// `ruta → contenido`: la llama `scripts/check-export.ts` (CLI y CI) y la prueban
// `audit.test.ts` con exportaciones armadas a mano. Verifica, sobre lo que de verdad se publica:
//   1. ningún campo prohibido del v2 (costos, proveedores, clientes, stock exacto) en HTML, JSON ni texto;
//   2. ningún marcador `[COMPLETAR…]` en metadata (`<head>`), JSON-LD, sitemap ni robots;
//   3. el sitemap lista solo páginas indexables (sin /pedido ni `catalogo-vacio`) y todas existen;
//   4. /pedido, su confirmación y la ruta de relleno `catalogo-vacio` llevan `noindex`;
//   5. cada ficha tiene canónica, Open Graph, y JSON-LD `Product` sin claves ni valores ajenos;
//   6. `catalogo-index.json` y `buscador-index.json` solo tienen claves de la lista blanca del
//      catálogo público (y `suggested`, que son slugs);
//   7. en MODO PUBLICACIÓN (`publish: true`): ninguna URL absoluta del sitemap, robots, canónicas ni
//      Open Graph apunta a localhost, una IP o un dominio reservado (`.invalid`, `.test`, `.example`…),
//      y no hay rastro del catálogo sintético de muestra (`muestra-`).
import { SAMPLE_ID_PREFIX } from "../../src/lib/catalog/snapshot-source.ts";
import { isPublicHostname } from "../../src/lib/seo/site.ts";
import { ALLOWED_KEYS, FORBIDDEN_KEYS, collectKeys } from "../catalog/privacy-rules.ts";

/** Ruta relativa a `out/` con barras (`perfumes/x.html`) → contenido de texto. */
export type ExportFiles = ReadonlyMap<string, string>;

export type AuditProblem = { file: string; rule: string; detail: string };

const MARKER = /\[\s*completar/i;
/** Ficha de producto o de relleno: `perfumes/<slug>.html` / `relojes/<slug>.html`. */
const PRODUCT_FILE = /^(perfumes|relojes)\/([^/]+)\.html$/;
const FILLER_SLUG = "catalogo-vacio";
/** Páginas del pedido: se pueden usar pero no se indexan. */
const NOINDEX_FILES = ["pedido.html", "pedido/confirmacion.html"];

/** Claves que puede tener el JSON-LD `Product` y sus `Offer`. Todo lo demás es un hallazgo. */
const PRODUCT_KEYS = new Set([
  "@context",
  "@type",
  "name",
  "description",
  "sku",
  "url",
  "brand",
  "image",
  "offers",
]);
const OFFER_KEYS = new Set([
  "@type",
  "url",
  "sku",
  "name",
  "price",
  "priceCurrency",
  "availability",
]);
const AVAILABILITY_URLS = new Set([
  "https://schema.org/InStock",
  "https://schema.org/LimitedAvailability",
]);

function headOf(html: string): string {
  return /<head[\s\S]*?<\/head>/i.exec(html)?.[0] ?? "";
}

function jsonLdBlocks(html: string): string[] {
  return [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/gi)].map(
    (match) => match[1] ?? "",
  );
}

const NOINDEX = /<meta[^>]+name="robots"[^>]+content="[^"]*noindex/i;

function auditForbiddenKeys(files: ExportFiles, out: AuditProblem[]): void {
  for (const [file, content] of files) {
    if (file.startsWith("_next/static/") || !/\.(html|txt|json|xml)$/.test(file)) continue;
    for (const key of FORBIDDEN_KEYS) {
      // `"key":` en JSON y en el payload RSC (`\"key\":`).
      if (new RegExp(`\\\\?"${key}\\\\?"\\s*:`).test(content)) {
        out.push({ file, rule: "campo-prohibido", detail: `aparece la clave «${key}»` });
      }
    }
  }
}

function auditMarkers(files: ExportFiles, out: AuditProblem[]): void {
  for (const [file, content] of files) {
    if (/\.html$/.test(file)) {
      if (MARKER.test(headOf(content))) {
        out.push({
          file,
          rule: "marcador",
          detail: "marcador [COMPLETAR] en <head> (metadata/OG)",
        });
      }
      for (const block of jsonLdBlocks(content)) {
        if (MARKER.test(block)) {
          out.push({ file, rule: "marcador", detail: "marcador [COMPLETAR] en JSON-LD" });
        }
      }
    } else if (/(^|\/)(sitemap\.xml|robots\.txt)$/.test(file) && MARKER.test(content)) {
      out.push({ file, rule: "marcador", detail: "marcador [COMPLETAR] en sitemap/robots" });
    }
  }
}

function sitemapPaths(files: ExportFiles, out: AuditProblem[]): string[] | null {
  const xml = files.get("sitemap.xml");
  if (xml === undefined) {
    out.push({ file: "sitemap.xml", rule: "sitemap", detail: "falta sitemap.xml" });
    return null;
  }
  return [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => {
    try {
      return new URL(match[1] ?? "").pathname;
    } catch {
      out.push({ file: "sitemap.xml", rule: "sitemap", detail: `URL inválida: ${match[1]}` });
      return "";
    }
  });
}

function fileForPath(path: string): string {
  return path === "/" ? "index.html" : `${path.replace(/^\//, "")}.html`;
}

function auditSitemap(files: ExportFiles, out: AuditProblem[]): void {
  const paths = sitemapPaths(files, out);
  if (!paths) return;
  for (const path of paths) {
    if (path.startsWith("/pedido") || path.includes(FILLER_SLUG)) {
      out.push({ file: "sitemap.xml", rule: "sitemap", detail: `no debe listar ${path}` });
    }
    if (path && !files.has(fileForPath(path))) {
      out.push({
        file: "sitemap.xml",
        rule: "sitemap",
        detail: `lista ${path}, que no existe en el export`,
      });
    }
  }
  const listed = new Set(paths.map(fileForPath));
  for (const file of files.keys()) {
    const slug = PRODUCT_FILE.exec(file)?.[2];
    if (slug && slug !== FILLER_SLUG && !listed.has(file)) {
      out.push({ file, rule: "sitemap", detail: "ficha que no está en el sitemap" });
    }
  }
}

function auditNoIndex(files: ExportFiles, out: AuditProblem[]): void {
  const fillers = [...files.keys()].filter((file) => PRODUCT_FILE.exec(file)?.[2] === FILLER_SLUG);
  for (const file of [...NOINDEX_FILES, ...fillers]) {
    const html = files.get(file);
    if (html === undefined) continue;
    if (!NOINDEX.test(headOf(html))) {
      out.push({
        file,
        rule: "noindex",
        detail: 'debería llevar <meta name="robots" content="noindex…">',
      });
    }
  }
}

function validateProductJsonLd(file: string, raw: string, out: AuditProblem[]): void {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    out.push({ file, rule: "json-ld", detail: "el JSON-LD no es JSON válido" });
    return;
  }
  const product = data as Record<string, unknown>;
  for (const key of Object.keys(product)) {
    if (!PRODUCT_KEYS.has(key))
      out.push({ file, rule: "json-ld", detail: `clave ajena en Product: ${key}` });
  }
  if (product["@type"] !== "Product")
    out.push({ file, rule: "json-ld", detail: "@type no es Product" });
  const offers = Array.isArray(product.offers) ? product.offers : [product.offers];
  for (const offer of offers as Record<string, unknown>[]) {
    if (!offer || typeof offer !== "object") continue;
    for (const key of Object.keys(offer)) {
      if (!OFFER_KEYS.has(key))
        out.push({ file, rule: "json-ld", detail: `clave ajena en Offer: ${key}` });
    }
    if (typeof offer.price !== "string" || !/^\d+$/.test(offer.price)) {
      out.push({
        file,
        rule: "json-ld",
        detail: "price debe ser un entero en guaraníes, como string",
      });
    }
    if (offer.priceCurrency !== "PYG")
      out.push({ file, rule: "json-ld", detail: "priceCurrency debe ser PYG" });
    if (offer.availability !== undefined && !AVAILABILITY_URLS.has(String(offer.availability))) {
      out.push({
        file,
        rule: "json-ld",
        detail: `availability no admitida: ${String(offer.availability)}`,
      });
    }
  }
}

function auditProductPages(files: ExportFiles, out: AuditProblem[]): void {
  for (const [file, html] of files) {
    const match = PRODUCT_FILE.exec(file);
    if (!match || match[2] === FILLER_SLUG) continue;
    const head = headOf(html);
    if (!/<link rel="canonical" href="https?:\/\/[^"]+"/.test(head)) {
      out.push({ file, rule: "metadata", detail: "falta la URL canónica absoluta" });
    }
    for (const property of ["og:title", "og:description", "og:image", "og:url", "og:locale"]) {
      if (!head.includes(`property="${property}"`)) {
        out.push({ file, rule: "metadata", detail: `falta ${property}` });
      }
    }
    if (!head.includes('content="es_PY"'))
      out.push({ file, rule: "metadata", detail: "og:locale no es es_PY" });
    if (!head.includes('name="twitter:card"'))
      out.push({ file, rule: "metadata", detail: "falta twitter:card" });
    const blocks = jsonLdBlocks(html);
    if (blocks.length !== 1) {
      out.push({
        file,
        rule: "json-ld",
        detail: `se esperaba 1 bloque JSON-LD y hay ${blocks.length}`,
      });
    }
    for (const block of blocks) validateProductJsonLd(file, block, out);
  }
}

/** Los índices que pide el navegador y las claves que suman a las del catálogo público. */
const INDEX_FILES: ReadonlyMap<string, readonly string[]> = new Map([
  ["catalogo-index.json", []],
  // Buscador (WP-S13): `suggested` son slugs.
  ["buscador-index.json", ["suggested"]],
]);

function auditIndexKeys(files: ExportFiles, out: AuditProblem[]): void {
  for (const [file, extra] of INDEX_FILES) {
    const raw = files.get(file);
    if (raw === undefined) continue;
    let data: unknown;
    try {
      data = JSON.parse(raw);
    } catch {
      out.push({ file, rule: "lista-blanca", detail: "no es JSON válido" });
      continue;
    }
    for (const key of collectKeys(data)) {
      if (!ALLOWED_KEYS.has(key) && !extra.includes(key)) {
        out.push({
          file,
          rule: "lista-blanca",
          detail: `clave fuera de la lista blanca: «${key}»`,
        });
      }
    }
  }
}

function hostOf(url: string): string | null {
  try {
    return new URL(url).hostname;
  } catch {
    return null;
  }
}

/** URL absolutas de lo que los buscadores leen: sitemap, robots, canónicas y Open Graph. */
function publicUrls(files: ExportFiles): { file: string; url: string }[] {
  const urls: { file: string; url: string }[] = [];
  for (const [file, content] of files) {
    if (file === "sitemap.xml") {
      for (const match of content.matchAll(/<loc>([^<]+)<\/loc>/g))
        urls.push({ file, url: match[1] ?? "" });
    } else if (file === "robots.txt") {
      for (const match of content.matchAll(/^Sitemap:\s*(\S+)/gim))
        urls.push({ file, url: match[1] ?? "" });
    } else if (file.endsWith(".html")) {
      const head = headOf(content);
      for (const match of head.matchAll(/<link rel="canonical" href="([^"]+)"/g))
        urls.push({ file, url: match[1] ?? "" });
      for (const match of head.matchAll(/<meta property="og:(?:url|image)" content="([^"]+)"/g)) {
        urls.push({ file, url: match[1] ?? "" });
      }
    }
  }
  return urls;
}

function auditPublication(files: ExportFiles, out: AuditProblem[]): void {
  for (const { file, url } of publicUrls(files)) {
    const host = hostOf(url);
    if (host === null || !url.startsWith("https://") || !isPublicHostname(host)) {
      out.push({
        file,
        rule: "site-url",
        detail: `la URL ${url} no es una dirección pública https (¿falta SITE_URL?)`,
      });
    }
  }
  for (const [file, content] of files) {
    if (file.startsWith("_next/static/") || !/\.(html|txt|json|xml)$/.test(file)) continue;
    if (content.includes(SAMPLE_ID_PREFIX)) {
      out.push({
        file,
        rule: "catalogo-muestra",
        detail: `rastro del catálogo de muestra («${SAMPLE_ID_PREFIX}»): no se publica`,
      });
    }
  }
}

/** Todos los hallazgos del export; vacío si cumple todo. Con `publish` suma las reglas de publicación. */
export function auditExport(
  files: ExportFiles,
  options: { publish?: boolean } = {},
): AuditProblem[] {
  const problems: AuditProblem[] = [];
  auditForbiddenKeys(files, problems);
  auditMarkers(files, problems);
  auditSitemap(files, problems);
  auditNoIndex(files, problems);
  auditProductPages(files, problems);
  auditIndexKeys(files, problems);
  if (options.publish) auditPublication(files, problems);
  return problems;
}

export function formatAudit(problems: readonly AuditProblem[]): string {
  return [
    `${problems.length} hallazgo(s) en el export:`,
    ...problems.map((problem) => `  - [${problem.rule}] ${problem.file}: ${problem.detail}`),
  ].join("\n");
}
