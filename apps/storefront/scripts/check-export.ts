// `pnpm storefront:check-export` (WP-S05): audita `apps/storefront/out/` (`scripts/export/audit.ts`).
// Con `--publish` o `STOREFRONT_ENFORCE_BUSINESS=1` (el build de publicación, WP-S06) suma las reglas
// de publicación: dominio real en las URL y ningún rastro del catálogo de muestra.
// Corre después de `pnpm --filter @joda/storefront build`; sale con 1 si hay hallazgos.
import { readdir, readFile } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { ENFORCE_FLAG } from "../src/config/enforce.ts";
import { auditExport, formatAudit } from "./export/audit.ts";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
// Primer argumento que no sea una opción (`--publish`): la carpeta del export (por defecto `out`).
const outDir = resolve(root, process.argv.slice(2).find((arg) => !arg.startsWith("--")) ?? "out");

async function walk(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  const nested = await Promise.all(
    entries.map((entry) =>
      entry.isDirectory() ? walk(join(dir, entry.name)) : Promise.resolve([join(dir, entry.name)]),
    ),
  );
  return nested.flat();
}

const files = new Map<string, string>();
for (const path of await walk(outDir).catch(() => [])) {
  if (!/\.(html|txt|json|xml)$/.test(path)) continue;
  files.set(relative(outDir, path).split("\\").join("/"), await readFile(path, "utf8"));
}
if (files.size === 0) {
  console.error(`No hay export en ${outDir}: corré primero el build del storefront.`);
  process.exit(1);
}

const flag = (process.env[ENFORCE_FLAG] ?? "").trim().toLowerCase();
const publish = process.argv.includes("--publish") || flag === "1" || flag === "true";
const problems = auditExport(files, { publish });
if (problems.length > 0) {
  console.error(formatAudit(problems));
  process.exit(1);
}
console.log(
  `Export auditado${publish ? " (modo publicación)" : ""}: ${files.size} archivos de texto, sin hallazgos.`,
);
