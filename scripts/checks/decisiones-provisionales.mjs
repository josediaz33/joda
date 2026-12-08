#!/usr/bin/env node
// Falla si una decisión provisional no tiene todas sus columnas (AGENTS.md, «Modo bloque autónomo»:
// WP · pregunta · opción elegida · alternativa · cómo revertir), si está en el archivo de otro WP,
// si un archivo pasa de 60 KB o si el índice y los archivos no coinciden (WP-M33).
// Uso: node scripts/checks/decisiones-provisionales.mjs            (índice + docs/decisiones/*.md)
//      node scripts/checks/decisiones-provisionales.mjs <ruta>...  (solo esos archivos de WP)
import { readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { contarFilas, revisarArchivoDecisiones, revisarIndice } from "./lib/decisiones.mjs";

const INDICE = "docs/decisiones-provisionales.md";
const CARPETA = "docs/decisiones";

const problemas = [];
const reportar = (ruta, errores) => {
  if (errores.length)
    problemas.push(`${ruta}: ${errores.length} problema(s)`, ...errores.map((e) => `- ${e}`));
};

const rutas =
  process.argv.length > 2
    ? process.argv.slice(2)
    : readdirSync(CARPETA)
        .filter((n) => n.endsWith(".md"))
        .sort()
        .map((n) => join(CARPETA, n));

const filas = new Map();
for (const ruta of rutas) {
  const buffer = readFileSync(ruta);
  const texto = buffer.toString("utf8");
  reportar(ruta, revisarArchivoDecisiones(basename(ruta), texto, buffer.length));
  filas.set(basename(ruta), contarFilas(texto));
}
if (process.argv.length <= 2) reportar(INDICE, revisarIndice(readFileSync(INDICE, "utf8"), filas));

if (problemas.length) {
  for (const p of problemas) console.error(p);
  console.error(
    "\nToda decisión lleva sus cinco columnas, en docs/decisiones/WP-<id>.md, con su fila en el índice" +
      ` (${INDICE}). Si no se puede deshacer, escribí «No revertible: <motivo>».`,
  );
  process.exit(1);
}
const total = [...filas.values()].reduce((a, b) => a + b, 0);
console.log(
  `decisiones: OK, ${total} filas en ${filas.size} archivo(s), todas con sus cinco columnas.`,
);
