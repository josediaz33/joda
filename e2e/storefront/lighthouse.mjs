#!/usr/bin/env node
/* global console, process, URL, fetch, setTimeout */
// Presupuesto de Lighthouse de la tienda de temporada (WP-S05): rendimiento >= 90 y accesibilidad
// >= 95 en celular (emulación y throttling por defecto de Lighthouse) sobre inicio, catálogo, una
// ficha y /pedido. Mide el export servido por `serve-export.mjs`. El rendimiento es la mediana de
// varias corridas (la simulación varía unos puntos entre una y otra).
//
// Uso: node e2e/storefront/lighthouse.mjs [--base http://127.0.0.1:4310] [--runs 3]
//   [--json salida.json] [--serve]
// Con `--serve` levanta él mismo `serve-export.mjs` en el puerto de `--base` (el CI);
// sin él mide un servidor que ya esté corriendo.
// Sale con 1 si alguna página queda por debajo del presupuesto.
import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { launch } from "chrome-launcher";
import { chromium } from "@playwright/test";
import lighthouse from "lighthouse";

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const index = args.indexOf(name);
  return index >= 0 && args[index + 1] ? args[index + 1] : fallback;
};
const base = option("--base", "http://127.0.0.1:4310").replace(/\/$/, "");
const runs = Number(option("--runs", "3"));
const jsonOut = option("--json", "");

const BUDGET = { performance: 90, accessibility: 95 };

const median = (values) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];

let server = null;
if (args.includes("--serve")) {
  server = spawn(
    process.execPath,
    [fileURLToPath(new URL("./serve-export.mjs", import.meta.url)), "--port", new URL(base).port],
    { stdio: "inherit" },
  );
  for (let attempt = 0; attempt < 50; attempt += 1) {
    if (
      await fetch(base).then(
        () => true,
        () => false,
      )
    )
      break;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
}

/** Primera ficha de perfume del catálogo exportado (o la de relleno si el catálogo está vacío). */
async function productPath() {
  const sitemap = await (await fetch(`${base}/sitemap.xml`)).text();
  const match = sitemap.match(/<loc>https?:\/\/[^/]+(\/perfumes\/[^<]+)<\/loc>/);
  return match ? match[1] : "/perfumes/catalogo-vacio";
}

const pages = [
  ["inicio", "/"],
  ["catálogo", "/catalogo"],
  ["ficha", await productPath()],
  ["pedido", "/pedido"],
];

const chrome = await launch({
  chromePath: chromium.executablePath(),
  chromeFlags: ["--headless=new", "--no-sandbox", "--disable-gpu"],
});

const rows = [];
try {
  for (const [name, path] of pages) {
    const results = [];
    // La primera carga de cada página (caché de código y de disco en frío) no se cuenta: calienta.
    for (let run = -1; run < runs; run += 1) {
      const { lhr } = await lighthouse(`${base}${path}`, {
        port: chrome.port,
        output: "json",
        logLevel: "error",
        onlyCategories: ["performance", "accessibility", "best-practices", "seo"],
      });
      if (run >= 0) results.push(lhr);
    }
    // Auditorías de accesibilidad y buenas prácticas que fallan (la corrida más reciente): el diagnóstico va en el log.
    const lhr = results[results.length - 1];
    for (const category of ["accessibility", "best-practices"]) {
      for (const ref of lhr.categories[category].auditRefs) {
        const audit = lhr.audits[ref.id];
        if (audit.score !== null && audit.score < 1 && ref.weight > 0) {
          console.warn(`  [${path}] ${category}: ${audit.id} (${audit.score}) ${audit.title}`);
        }
      }
    }
    const score = (category) =>
      median(results.map((lhr) => Math.round((lhr.categories[category].score ?? 0) * 100)));
    const metric = (id) => median(results.map((lhr) => lhr.audits[id].numericValue ?? 0));
    rows.push({
      page: name,
      path,
      performance: score("performance"),
      accessibility: score("accessibility"),
      bestPractices: score("best-practices"),
      seo: score("seo"),
      lcpMs: Math.round(metric("largest-contentful-paint")),
      cls: Number(metric("cumulative-layout-shift").toFixed(3)),
      tbtMs: Math.round(metric("total-blocking-time")),
      transferKb: Math.round(metric("total-byte-weight") / 1024),
    });
  }
} finally {
  await chrome.kill();
}

server?.kill();
console.table(rows);
if (jsonOut) writeFileSync(jsonOut, JSON.stringify(rows, null, 2));
const failures = rows.filter(
  (row) => row.performance < BUDGET.performance || row.accessibility < BUDGET.accessibility,
);
for (const row of failures) {
  console.error(
    `Presupuesto incumplido en ${row.path}: rendimiento ${row.performance} (>= ${BUDGET.performance}), accesibilidad ${row.accessibility} (>= ${BUDGET.accessibility}).`,
  );
}
process.exit(failures.length ? 1 : 0);
