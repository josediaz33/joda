// `pnpm storefront:catalog` (WP-S01): snapshot del v2 → catálogo público
// (`.generated/catalog.json`) + imágenes webp (`public/catalog-img/`). Ambas
// salidas están fuera de git. Imprime solo conteos: nunca datos del snapshot.
import { mkdir, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Catalog } from "../src/lib/catalog/types.ts";
import { buildCatalog } from "./catalog/build.ts";
import { writeImageVariants } from "./catalog/images.ts";
import { loadSnapshot, resolveSnapshotPath } from "./catalog/snapshot.ts";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const catalogFile = join(root, ".generated", "catalog.json");
const imageDir = join(root, "public", "catalog-img");

const snapshotPath = resolveSnapshotPath(process.argv.slice(2), process.env);
const snapshot = await loadSnapshot(snapshotPath);

const { catalog, imageJobs, report } = buildCatalog({
  products: snapshot.products,
  imageIds: new Set(snapshot.images.keys()),
});

// Se vacía solo la carpeta de imágenes generadas, para que no queden fotos de productos retirados.
await rm(imageDir, { recursive: true, force: true });
const images = new Map<string, NonNullable<Catalog["products"][number]["image"]>>();
let imageFailures = 0;
for (const [slug, imageId] of imageJobs) {
  try {
    images.set(
      slug,
      await writeImageVariants({
        slug,
        bytes: snapshot.images.get(imageId) as Buffer,
        outDir: imageDir,
        publicBase: "/catalog-img",
      }),
    );
  } catch {
    imageFailures += 1;
  }
}
const final: Catalog = {
  products: catalog.products.map((product) => ({
    ...product,
    image: images.get(product.slug) ?? null,
  })),
};

await mkdir(dirname(catalogFile), { recursive: true });
await writeFile(catalogFile, JSON.stringify(final));

const withPhoto = final.products.filter((product) => product.image).length;
console.log(
  [
    `Catálogo generado: ${final.products.length} productos (${report.perfumes} perfumes, ${report.watches} relojes), ${report.variants} formatos de perfume.`,
    `Con foto: ${withPhoto}; sin foto: ${final.products.length - withPhoto}; fotos que no se pudieron procesar: ${imageFailures}.`,
    `Fuera del catálogo: ${report.skipped.hidden} ocultos en el v2, ${report.skipped.withoutStock} sellados o testers sin stock, ${report.skipped.perfumeWithoutFormats} perfumes sin formato con precio, ${report.skipped.watchWithoutPrice} relojes sin precio, ${report.skipped.otherKind} filas visibles de otro tipo.`,
    `Disponibilidad (formatos y relojes): ${report.availability.available} disponibles, ${report.availability.low} últimas unidades, ${report.availability.consult} a consultar.`,
    `Perfumes con decant (3, 5 o 10 ml): ${report.decantPerfumes}.`,
    `Salida: ${catalogFile} y ${imageDir}`,
  ].join("\n"),
);

if (report.excludedDecants.length > 0) {
  console.log(
    [
      `Decants del v2 que no se ofrecen (${report.excludedDecants.length}):`,
      ...report.excludedDecants.map((item) => `  - ${item.brand} ${item.name}: ${item.reason}`),
    ].join("\n"),
  );
}
if (report.unclassified.length > 0) {
  console.warn(
    [
      `AVISO: ${report.unclassified.length} perfumes sin género ni tipo (agregalos en src/config/perfume-categories.ts):`,
      ...report.unclassified.map((slug) => `  - ${slug}`),
    ].join("\n"),
  );
}
