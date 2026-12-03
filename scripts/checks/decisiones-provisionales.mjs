#!/usr/bin/env node
// Falla si una fila de docs/decisiones-provisionales.md no tiene todas sus columnas
// (AGENTS.md, «Modo bloque autónomo»: WP · pregunta · opción elegida · alternativa · cómo revertir).
// Uso: node scripts/checks/decisiones-provisionales.mjs [ruta]
import { readFileSync } from "node:fs";
import { revisarDecisiones } from "./lib/decisiones.mjs";

const ruta = process.argv[2] ?? "docs/decisiones-provisionales.md";
const errores = revisarDecisiones(readFileSync(ruta, "utf8"));
if (errores.length) {
  console.error(`${ruta}: ${errores.length} problema(s)`);
  for (const e of errores) console.error(`- ${e}`);
  console.error(
    "\nToda decisión lleva sus cinco columnas. Si no se puede deshacer, escribí «No revertible: <motivo>».",
  );
  process.exit(1);
}
console.log(`${ruta}: OK, todas las filas tienen sus cinco columnas.`);
