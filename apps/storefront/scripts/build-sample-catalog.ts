// `pnpm storefront:sample-catalog` (WP-S05): escribe el catálogo SINTÉTICO de muestra
// (`.generated/catalog.json` + `public/catalog-img/`) para el CI y las pruebas del export. Nunca pisa
// un catálogo real: si ya hay uno que no es de muestra, se niega (usá `--force` para reemplazarlo;
// `pnpm storefront:catalog` lo vuelve a generar desde el snapshot).
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Catalog } from "../src/lib/catalog/types.ts";
import { SAMPLE_PREFIX, buildSampleCatalog, withSyntheticImages } from "./sample/sample-catalog.ts";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const catalogFile = join(root, ".generated", "catalog.json");
const imageDir = join(root, "public", "catalog-img");
const force = process.argv.includes("--force");

const existing = await readFile(catalogFile, "utf8").then(
  (json) => JSON.parse(json) as Catalog,
  () => null,
);
const isReal = existing?.products.some((product) => !product.id.startsWith(SAMPLE_PREFIX));
if (isReal && !force) {
  console.error(
    "Ya hay un catálogo real en .generated/catalog.json: no se pisa con el de muestra. Usá --force si es lo que querés.",
  );
  process.exit(1);
}

const { catalog, withPhoto } = buildSampleCatalog();
await rm(imageDir, { recursive: true, force: true });
const final = await withSyntheticImages(catalog, withPhoto, imageDir);
await mkdir(dirname(catalogFile), { recursive: true });
await writeFile(catalogFile, JSON.stringify(final));
console.log(
  `Catálogo de MUESTRA generado: ${final.products.length} productos sintéticos (${withPhoto.size} con foto).`,
);
