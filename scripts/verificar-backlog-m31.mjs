#!/usr/bin/env node
// WP-M31: comprueba que la reestructuración del backlog (índice + docs/wp/) no perdió nada
// del backlog anterior, leído de git (por defecto el commit 0eb6316, el último con el
// backlog monolítico). Sin dependencias. Uso:
//   node scripts/verificar-backlog-m31.mjs [--base <sha>]
//
// Comprueba, contra el backlog anterior:
//   1. cada ID de fila existe en el índice nuevo, con el mismo estado, y tiene su archivo
//      (docs/wp/ si no está hecho, docs/wp/cerrados/ si sí);
//   2. el criterio de aceptación de cada fila aparece completo en el archivo de su WP;
//   3. cada nota (párrafo) del backlog anterior está en un archivo de WP abierto o, si es
//      la resolución recortada de un WP cerrado, su rango de líneas está citado por el
//      archivo del WP cerrado (recuperable con `git show <sha>:docs/backlog.md`).
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const argBase = process.argv.indexOf("--base");
const BASE = argBase > 0 ? process.argv[argBase + 1] : "0eb6316";
const old = execFileSync("git", ["show", `${BASE}:docs/backlog.md`], {
  encoding: "utf8",
  maxBuffer: 1 << 28,
});
const oldLines = old.split("\n");

// Solo letras y dígitos: inmune al reformateo de Prettier y a los escapes de Markdown.
const norm = (s) => s.replace(/[^\p{L}\p{N}]/gu, "").toLowerCase();

function splitCells(line) {
  const cells = [];
  let cur = "";
  let inCode = false;
  const s = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === "`") inCode = !inCode;
    if (ch === "\\" && s[i + 1] === "|") {
      cur += "\\|";
      i++;
    } else if (ch === "|" && !inCode) {
      cells.push(cur.trim());
      cur = "";
    } else cur += ch;
  }
  cells.push(cur.trim());
  return cells;
}

// Filas y párrafos de prosa del backlog anterior.
const rows = [];
const prose = [];
let chunk = null;
const chunks = [];
oldLines.forEach((l, i) => {
  if (l.trim() === "") chunk = null;
  else {
    if (!chunk) chunks.push((chunk = { start: i + 1, lines: [] }));
    chunk.lines.push(l);
    chunk.end = i + 1;
  }
});
for (const ch of chunks) {
  const first = ch.lines[0];
  if (/^\| ID/.test(first)) {
    const hdr = splitCells(first).map((c) => c.toLowerCase());
    const ci = hdr.findIndex((x) => x.startsWith("criterio"));
    for (const l of ch.lines.slice(2)) {
      const c = splitCells(l);
      const m = c[0].match(/^([☐◐☑])\s+WP-(\S+)$/u);
      if (m) rows.push({ id: m[2], state: m[1], criterio: c[ci] });
    }
  } else if (!/^(#|---|>)/.test(first)) prose.push(ch);
}

// Estructura nueva.
const wpDir = "docs/wp";
const files = new Map(); // ruta -> texto
const walk = (d) => {
  for (const e of readdirSync(d, { withFileTypes: true })) {
    const p = join(d, e.name);
    if (e.isDirectory()) walk(p);
    else if (e.name.endsWith(".md")) files.set(p.replaceAll("\\", "/"), readFileSync(p, "utf8"));
  }
};
walk(wpDir);
const index = readFileSync("docs/backlog.md", "utf8");

const fallos = [];
const falla = (m) => fallos.push(m);

// 1 y 2: IDs, estado, archivo y criterio.
let criteriosOk = 0;
for (const r of rows) {
  const dir = r.state === "☑" ? "cerrados/" : "";
  const path = `${wpDir}/${dir}WP-${r.id}.md`;
  const fila = index.split("\n").find((l) => l.includes(`[WP-${r.id}](wp/${dir}WP-${r.id}.md)`));
  if (!fila) falla(`${r.id}: sin fila en el índice (o enlace a otra carpeta)`);
  else if (!fila.trimStart().startsWith(`| ${r.state}`))
    falla(`${r.id}: el estado del índice difiere de ${r.state}`);
  if (!existsSync(path)) {
    falla(`${r.id}: falta ${path}`);
    continue;
  }
  if (norm(files.get(path)).includes(norm(r.criterio))) criteriosOk++;
  else falla(`${r.id}: el criterio de aceptación no está completo en ${path}`);
}

// IDs nuevos del índice que el backlog anterior no tenía (informativo).
const viejos = new Set(rows.map((r) => r.id));
const nuevos = [...index.matchAll(/\[WP-([^\]]+)\]\(wp\//g)]
  .map((m) => m[1])
  .filter((id) => !viejos.has(id));

// 3: notas.
const abiertos = norm(
  [...files]
    .filter(([p]) => !p.includes("/cerrados/"))
    .map(([, t]) => t)
    .join("\n"),
);
const rangos = [];
for (const [p, t] of files) {
  if (!p.includes("/cerrados/")) continue;
  for (const m of t.matchAll(/líneas ((?:\d+–\d+(?:, )?)+)/g)) {
    for (const r of m[1].split(", ")) {
      const [a, b] = r.split("–").map(Number);
      rangos.push([a, b]);
    }
  }
}
let enAbiertos = 0;
let enRangos = 0;
let enIndice = 0;
let reescritas = 0;
const primerBloque = oldLines.findIndex((l) => /^## Bloque/.test(l)) + 1;
const comoTomar = oldLines.findIndex((l) => /^## Cómo tomar/.test(l)) + 1;
const indiceNorm = norm(index);
for (const ch of prose) {
  if (abiertos.includes(norm(ch.lines.join("\n")))) enAbiertos++;
  else if (indiceNorm.includes(norm(ch.lines.join("\n")))) enIndice++;
  else if (ch.end < primerBloque || ch.start > comoTomar)
    reescritas++; // encabezado y «Cómo tomar un paquete»: reescritos a propósito
  else if (rangos.some(([a, b]) => ch.start >= a && ch.end <= b)) enRangos++;
  else
    falla(
      `nota de las líneas ${ch.start}–${ch.end} no está en ningún WP: ${ch.lines[0].slice(0, 70)}`,
    );
}

const ids = rows.length;
console.log(`Backlog base: ${BASE}  (${ids} filas de WP, ${prose.length} notas)`);
console.log(
  `IDs con fila de índice, estado y archivo: ${ids - fallos.filter((f) => /sin fila|estado|falta/.test(f)).length}/${ids}`,
);
console.log(`Criterios de aceptación completos en su archivo: ${criteriosOk}/${ids}`);
console.log(`Notas completas en archivos de WP abiertos: ${enAbiertos}`);
console.log(
  `Notas que siguen en el índice: ${enIndice}; reescritas a propósito (introducción y «Cómo tomar un paquete»): ${reescritas}`,
);
console.log(`Notas recortadas de WP cerrados (rango de líneas citado): ${enRangos}`);
console.log(`WP nuevos en el índice (no estaban en la base): ${nuevos.join(", ") || "ninguno"}`);
if (fallos.length) {
  console.error(`\nFALLA (${fallos.length}):`);
  for (const f of fallos) console.error(`- ${f}`);
  process.exit(1);
}
console.log("OK: no se perdió ningún ID, criterio ni nota.");
