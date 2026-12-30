// `pnpm storefront:catalog` (WP-S01): snapshot del v2 → catálogo público
// (`.generated/catalog.json`) + imágenes webp (`public/catalog-img/`). Ambas
// salidas están fuera de git. Imprime solo conteos: nunca datos del snapshot.
import { existsSync } from "node:fs";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { ACTIVE_CAMPAIGN } from "../src/config/campaign.ts";
import { APPROVED_COVERS, COVERS, PENDING_COVERS } from "../src/config/covers.ts";
import { MERGED_SLUGS } from "../src/config/merged-slugs.ts";
import { NAME_OVERRIDES } from "../src/config/name-overrides.ts";
import { STATIC_PRODUCTS } from "../src/config/static-products.ts";
import { PERFUME_CATEGORIES } from "../src/config/perfume-categories.ts";
import { resolveOffers } from "../src/lib/campaign/offers.ts";
import type { Catalog } from "../src/lib/catalog/types.ts";
import { buildCatalog } from "./catalog/build.ts";
import { writeImageVariants } from "./catalog/images.ts";
import { loadSnapshot, resolveSnapshotPath } from "./catalog/snapshot.ts";
import { resolveImagesDir } from "./covers/paths.ts";
import { resolveCover } from "./covers/resolve.ts";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const catalogFile = join(root, ".generated", "catalog.json");
const imageDir = join(root, "public", "catalog-img");

const snapshotPath = resolveSnapshotPath(process.argv.slice(2), process.env);
const snapshot = await loadSnapshot(snapshotPath);

const imagesDir = resolveImagesDir(process.argv.slice(2), process.env);
const { catalog, imageJobs, bottleJobs, report } = buildCatalog(
  {
    products: snapshot.products,
    imageIds: new Set(snapshot.images.keys()),
    saleItems: snapshot.saleItems,
    sales: snapshot.sales,
  },
  PERFUME_CATEGORIES,
  (slug, kind) =>
    resolveCover(slug, kind, {
      covers: COVERS,
      pending: PENDING_COVERS,
      approved: APPROVED_COVERS,
      imagesDir,
      exists: existsSync,
    }),
  NAME_OVERRIDES,
  { products: STATIC_PRODUCTS, merged: MERGED_SLUGS },
);

// Se vacía solo la carpeta de imágenes generadas, para que no queden fotos de productos retirados.
await rm(imageDir, { recursive: true, force: true });
let imageFailures = 0;
async function writeAll(jobs: typeof imageJobs, suffix = "") {
  const written = new Map<string, NonNullable<Catalog["products"][number]["image"]>>();
  for (const [slug, job] of jobs) {
    try {
      written.set(
        slug,
        await writeImageVariants({
          slug: `${slug}${suffix}`,
          bytes:
            job.from === "snapshot"
              ? (snapshot.images.get(job.id) as Buffer)
              : await readFile(job.path),
          outDir: imageDir,
          publicBase: "/catalog-img",
        }),
      );
    } catch {
      imageFailures += 1;
    }
  }
  return written;
}
const images = await writeAll(imageJobs);
const bottles = await writeAll(bottleJobs, "-frasco");
const final: Catalog = {
  bestSellers: catalog.bestSellers,
  products: catalog.products.map((product) => {
    const image = images.get(product.slug) ?? null;
    const bottleImage = bottles.get(product.slug);
    return product.kind === "perfume" && bottleImage
      ? { ...product, image, bottleImage }
      : { ...product, image };
  }),
};

await mkdir(dirname(catalogFile), { recursive: true });
await writeFile(catalogFile, JSON.stringify(final));

const withPhoto = final.products.filter((product) => product.image).length;
console.log(
  [
    `Catálogo generado: ${final.products.length} productos (${report.perfumes} perfumes, ${report.watches} relojes), ${report.variants} formatos de perfume.`,
    `Con foto: ${withPhoto}; sin foto: ${final.products.length - withPhoto}; fotos que no se pudieron procesar: ${imageFailures}.`,
    `Portadas pendientes de aprobación: ${report.pendingCovers} (ver src/config/covers.ts).`,
    `Fuera del catálogo: ${report.skipped.hidden} ocultos en el v2, ${report.skipped.withoutStock} sellados o testers sin stock, ${report.skipped.perfumeWithoutFormats} perfumes sin formato con precio, ${report.skipped.watchWithoutPrice} relojes sin precio, ${report.skipped.otherKind} filas visibles de otro tipo.`,
    `Disponibilidad (formatos y relojes): ${report.availability.available} disponibles, ${report.availability.low} últimas unidades, ${report.availability.consult} a consultar.`,
    `Visibles: decants ${report.decantPerfumes} (${report.consultDecants} a consultar precio) · sellados ${report.sealedFormats} · testers ${report.testerFormats} · relojes ${report.watches}.`,
    `Salida: ${catalogFile} y ${imageDir}`,
  ].join("\n"),
);

const notices: [string, string[]][] = [
  [
    "Líneas de static-products.ts que ya se pueden borrar (el v2 ya trae el dato)",
    report.static.deletable,
  ],
  ["La lista de ofertas le gana al v2 en estos precios", report.static.overridden],
  ["Fichas que solo existen en static-products.ts", report.static.onlyStatic],
  [
    "AVISO: posibles duplicados (unilos en config/merged-slugs.ts si son el mismo perfume)",
    report.static.possibleDuplicates,
  ],
  ["Decants sin precio que no se agregan", report.static.hidden],
  ["AVISO: revisar en el v2 (no se resuelve solo)", report.static.attention],
  [
    "AVISO: ofertas de la campaña que no se aplican (detalle: campaign-check)",
    resolveOffers(final.products, ACTIVE_CAMPAIGN.offers).skipped.map(({ offer }) => offer.name),
  ],
];
for (const [title, lines] of notices) {
  if (lines.length === 0) continue;
  console.log([`${title} (${lines.length}):`, ...lines.map((line) => `  - ${line}`)].join("\n"));
}
if (report.excludedDecants.length > 0) {
  console.log(
    [
      `Decants del v2 que no se ofrecen (${report.excludedDecants.length}):`,
      ...report.excludedDecants.map((item) => `  - ${item.brand} ${item.name}: ${item.reason}`),
    ].join("\n"),
  );
}
if (report.withoutCover.length > 0) {
  console.warn(
    [
      `AVISO: ${report.withoutCover.length} perfumes salen con placeholder porque no hay portada que les sirva:`,
      ...report.withoutCover.map((item) => `  - ${item.brand} ${item.name}: ${item.reason}`),
    ].join("\n"),
  );
}
if (report.withoutBottle.length > 0) {
  console.warn(
    [
      `AVISO: ${report.withoutBottle.length} perfumes en frasco y decant sin foto del frasco solo (placeholder en «Perfumes»):`,
      ...report.withoutBottle.map((item) => `  - ${item.brand} ${item.name}`),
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
