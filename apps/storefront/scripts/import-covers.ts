// `pnpm storefront:covers` (WP-S10): convierte las portadas de `joda-images` (según
// `src/config/covers.ts`) en las WebP versionadas de `apps/storefront/covers/`. Incluye las
// pendientes SOLO si están en `APPROVED_COVERS`. Solo lee de `joda-images`. `sharp` descarta los
// metadatos (EXIF, GPS).
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";
import { APPROVED_COVERS, COVERS, PENDING_COVERS, type CoverKind } from "../src/config/covers.ts";
import { composeCover, DECANT_STRIP } from "./covers/compose.ts";
import {
  COVERS_DIR,
  isDecantCover,
  masterName,
  pendingSource,
  resolveImagesDir,
} from "./covers/paths.ts";

const MASTER_SIZE = 1080;
const MASTER_QUALITY = 84;

const imagesDir = resolveImagesDir(process.argv.slice(2), process.env);
if (!existsSync(imagesDir)) {
  console.error(`No existe la carpeta de imágenes ${imagesDir}. Pasá --images <ruta>.`);
  process.exit(1);
}

const jobs = new Map<string, string>();
// Las fotos `bottle` (WP-S19) se componen centradas en el molde. `true`: salen de la propia portada
// de decants y antes se recorta el frasco.
const loose = new Map<string, boolean>();
for (const [slug, cover] of Object.entries(COVERS)) {
  for (const [kind, file] of Object.entries(cover)) {
    jobs.set(masterName(slug, kind as CoverKind), join(imagesDir, file));
    if (kind === "bottle")
      loose.set(masterName(slug, kind), isDecantCover(slug, file, cover.decant));
  }
}
for (const slug of APPROVED_COVERS) {
  const pending = PENDING_COVERS[slug];
  if (!pending) {
    console.error(`${slug} está en APPROVED_COVERS pero no en PENDING_COVERS.`);
    process.exit(1);
  }
  jobs.set(masterName(slug, pending.kind), pendingSource(imagesDir, slug));
}

await mkdir(COVERS_DIR, { recursive: true });
async function bottleOnly(source: string, fromCover: boolean): Promise<Buffer> {
  if (!fromCover) return composeCover(await readFile(source));
  const left = { left: 0, top: 0, width: DECANT_STRIP.left, height: MASTER_SIZE };
  return composeCover(await sharp(source).resize(MASTER_SIZE).extract(left).png().toBuffer());
}

const missing: string[] = [];
for (const [name, source] of jobs) {
  if (!existsSync(source)) {
    missing.push(source);
    continue;
  }
  const fromCover = loose.get(name);
  await sharp(fromCover === undefined ? source : await bottleOnly(source, fromCover))
    .rotate()
    .resize({ width: MASTER_SIZE, height: MASTER_SIZE, fit: "inside", withoutEnlargement: true })
    .flatten({ background: "#ffffff" })
    .webp({ quality: MASTER_QUALITY })
    .toFile(join(COVERS_DIR, name));
}
// Lo que ya no está en la configuración (o dejó de estar aprobado) no queda publicado.
for (const name of await readdir(COVERS_DIR)) {
  if (!jobs.has(name)) await rm(join(COVERS_DIR, name));
}

console.log(`Portadas importadas: ${jobs.size - missing.length} en ${COVERS_DIR}.`);
if (missing.length > 0) {
  console.error(["Faltan estos archivos:", ...missing.map((file) => `  - ${file}`)].join("\n"));
  process.exit(1);
}
