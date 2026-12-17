#!/usr/bin/env node
/* global console, process, URL */
// Servidor estático del export de la tienda de temporada (WP-S05). Solo para probar
// `apps/storefront/out/` en local y en CI (Playwright, axe y Lighthouse): imita lo que hará el
// hosting real (URLs limpias `/catalogo` → `catalogo.html`, 404.html con estado 404, gzip y caché
// larga de los archivos con huella). No es un servidor de producción.
//
// Uso: node e2e/storefront/serve-export.mjs [--port 4310] [--dir apps/storefront/out]
import { createServer } from "node:http";
import { existsSync, readFileSync, statSync } from "node:fs";
import { extname, join, normalize, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

const repoRoot = resolve(fileURLToPath(new URL("../..", import.meta.url)));
const args = process.argv.slice(2);
const option = (name, fallback) => {
  const index = args.indexOf(name);
  return index >= 0 && args[index + 1] ? args[index + 1] : fallback;
};
const port = Number(option("--port", "4310"));
const root = resolve(repoRoot, option("--dir", "apps/storefront/out"));

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webp": "image/webp",
  ".jpg": "image/jpeg",
  ".woff2": "font/woff2",
  ".ico": "image/x-icon",
};
const COMPRESSIBLE = new Set([".html", ".css", ".js", ".json", ".txt", ".xml", ".svg"]);

function resolveFile(pathname) {
  const clean = normalize(decodeURIComponent(pathname)).replace(/^([/\\])+/, "");
  const base = join(root, clean);
  if (base !== root && !base.startsWith(root + sep)) return null;
  const candidates = [base, `${base}.html`, join(base, "index.html")];
  return candidates.find((file) => existsSync(file) && statSync(file).isFile()) ?? null;
}

/**
 * Cabeceras de `out/_headers` (el archivo que lee Cloudflare Pages): bloques de una ruta (`/*` o
 * `/prefijo/*`) seguida de líneas `Nombre: valor` con sangría. Así las pruebas corren con la misma
 * CSP y caché que la publicación.
 */
function readHeaderRules() {
  const file = join(root, "_headers");
  if (!existsSync(file)) return [];
  const rules = [];
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    if (!line.trim() || line.trimStart().startsWith("#")) continue;
    if (!/^\s/.test(line)) rules.push({ pattern: line.trim(), headers: {} });
    else if (rules.length) {
      const [name, ...value] = line.trim().split(":");
      rules[rules.length - 1].headers[name.trim().toLowerCase()] = value.join(":").trim();
    }
  }
  return rules;
}
const headerRules = readHeaderRules();
function rulesFor(pathname) {
  return headerRules
    .filter(({ pattern }) =>
      pattern.endsWith("*") ? pathname.startsWith(pattern.slice(0, -1)) : pathname === pattern,
    )
    .reduce((all, rule) => ({ ...all, ...rule.headers }), {});
}

const gzipCache = new Map();

const server = createServer((request, response) => {
  const { pathname } = new URL(request.url ?? "/", "http://localhost");
  let file = null;
  try {
    file = resolveFile(pathname);
  } catch {
    file = null;
  }
  let status = 200;
  if (!file) {
    file = join(root, "404.html");
    status = 404;
  }
  const ext = extname(file);
  const headers = { "content-type": TYPES[ext] ?? "application/octet-stream" };
  const immutable = /^\/(_next\/static|catalog-img|fonts)\//.test(pathname);
  headers["cache-control"] = immutable ? "public, max-age=31536000, immutable" : "no-cache";
  Object.assign(headers, rulesFor(pathname));
  let body = readFileSync(file);
  if (COMPRESSIBLE.has(ext) && /\bgzip\b/.test(String(request.headers["accept-encoding"] ?? ""))) {
    // La clave incluye la fecha de modificación: un nuevo `next build` no sirve el gzip viejo.
    const key = `${file}:${statSync(file).mtimeMs}`;
    if (!gzipCache.has(key)) gzipCache.set(key, gzipSync(body, { level: 9 }));
    body = gzipCache.get(key);
    headers["content-encoding"] = "gzip";
  }
  headers["content-length"] = body.length;
  response.writeHead(status, headers);
  response.end(request.method === "HEAD" ? undefined : body);
});

server.listen(port, "127.0.0.1", () => {
  console.log(`Sirviendo ${root} en http://127.0.0.1:${port}`);
});
