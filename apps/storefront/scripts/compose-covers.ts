// `pnpm storefront:compose-cover --jobs <trabajos.json>` (WP-S10): compone las portadas que faltan y
// las deja en `joda-images/Catalogo/_nuevas/`, que es lo ÚNICO que escribe en esa carpeta, junto con
// la hoja de contacto de todo lo pendiente. Sin `--jobs` solo rehace la hoja.
// Trabajos: [{ "slug": "…", "bottle": "Fotos Catalogo Joda/x.png", "keep": false }]
// `bottle` es relativo a `joda-images` (o absoluto); `keep: true` copia una portada ya armada.
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { isAbsolute, join, resolve } from "node:path";
import sharp, { type OverlayOptions } from "sharp";
import { APPROVED_COVERS, PENDING_COVERS, RESOLVED_SHEET_ITEMS } from "../src/config/covers.ts";
import { composeCover } from "./covers/compose.ts";
import { pendingSource, resolveImagesDir } from "./covers/paths.ts";

const args = process.argv.slice(2);
const imagesDir = resolveImagesDir(args, process.env);
const outDir = join(imagesDir, "Catalogo", "_nuevas");
/** Portada existente de la que se toman los tres decants. */
const decantSourceFile = join(imagesDir, "Catalogo", "9PM BLACK.png");

type Job = { slug: string; bottle: string; keep?: boolean };

await mkdir(outDir, { recursive: true });
const jobsIndex = args.indexOf("--jobs");
if (jobsIndex >= 0) {
  const jobs = JSON.parse(await readFile(resolve(args[jobsIndex + 1] ?? ""), "utf8")) as Job[];
  for (const job of jobs) {
    const pending = PENDING_COVERS[job.slug];
    if (!pending) throw new Error(`${job.slug} no está en PENDING_COVERS.`);
    const file = isAbsolute(job.bottle) ? job.bottle : join(imagesDir, job.bottle);
    const bytes = await readFile(file);
    const image = job.keep
      ? await sharp(bytes).png().toBuffer()
      : await composeCover(
          bytes,
          pending.kind === "decant" ? await readFile(decantSourceFile) : undefined,
        );
    await writeFile(pendingSource(imagesDir, job.slug), image);
  }
  console.log(`Portadas escritas: ${jobs.length}.`);
}

const CELL = 360;
const LABEL = 70;
const COLUMNS = 5;

const escape = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;");
/** Parte un texto en líneas cortas para el SVG (sin ajuste automático). */
const wrap = (value: string, size: number) =>
  value.match(new RegExp(`.{1,${size}}(\\s|$)|.{1,${size}}`, "g")) ?? [];

// Cada ítem conserva su número y su lugar: lo aprobado o resuelto queda marcado, no desaparece.
const entries = [
  ...Object.entries(PENDING_COVERS).map(([slug, pending]) => ({
    slug,
    ...pending,
    mark: APPROVED_COVERS.includes(slug) ? "APROBADA" : "",
  })),
  ...RESOLVED_SHEET_ITEMS.map((resolved) => ({ ...resolved, mark: "RESUELTA" })),
].sort((a, b) => a.item - b.item);
const layers: OverlayOptions[] = [];
for (const [index, { slug, item, note, mark }] of entries.entries()) {
  const left = (index % COLUMNS) * CELL;
  const top = Math.floor(index / COLUMNS) * (CELL + LABEL);
  if (!existsSync(pendingSource(imagesDir, slug))) {
    throw new Error(`Falta ${pendingSource(imagesDir, slug)}: componela con --jobs.`);
  }
  layers.push({
    input: await sharp(pendingSource(imagesDir, slug))
      .resize(CELL - 4, CELL - 4, { fit: "contain", background: "#ffffff" })
      .png()
      .toBuffer(),
    left: left + 2,
    top: top + 2,
  });
  if (mark) {
    layers.push({
      input: Buffer.from(
        `<svg width="${CELL}" height="44"><rect width="100%" height="100%" fill="#123b30"/><text x="${CELL / 2}" y="29" text-anchor="middle" font-family="Arial" font-size="20" font-weight="bold" fill="#ffffff">${mark}</text></svg>`,
      ),
      left,
      top: top + CELL / 2 - 22,
    });
  }
  const lines = [...wrap(`${item}. ${slug}`, 50), ...wrap(note, 56)].slice(0, 4);
  const text = lines
    .map(
      (line, n) =>
        `<text x="6" y="${15 + n * 16}" font-family="Arial" font-size="13">${escape(line)}</text>`,
    )
    .join("");
  layers.push({
    input: Buffer.from(
      `<svg width="${CELL}" height="${LABEL}"><rect width="100%" height="100%" fill="#f2efe8"/>${text}</svg>`,
    ),
    left,
    top: top + CELL,
  });
}
if (entries.length > 0) {
  const sheet = join(outDir, "_hoja-de-contacto.jpg");
  await sharp({
    create: {
      width: COLUMNS * CELL,
      height: Math.ceil(entries.length / COLUMNS) * (CELL + LABEL),
      channels: 3,
      background: "#999999",
    },
  })
    .composite(layers)
    .jpeg({ quality: 86 })
    .toFile(sheet);
  const open = entries.filter((entry) => !entry.mark).length;
  console.log(`Hoja de contacto (${entries.length} ítems, ${open} pendientes): ${sheet}`);
}
