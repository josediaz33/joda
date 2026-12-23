// `pnpm storefront:compose-cover --jobs <trabajos.json>` (WP-S10): compone las portadas que faltan y
// las deja en `joda-images/Catalogo/_nuevas/`, que es lo ÚNICO que escribe en esa carpeta, junto con
// la hoja de contacto de todo lo pendiente. Sin `--jobs` solo rehace la hoja.
// Trabajos: [{ "slug": "…", "bottle": "Fotos Catalogo Joda/x.png" }]
// `bottle` es relativo a `joda-images` (o absoluto). Opcionales: `keep: true` copia una portada ya
// armada; `withBox: true` es una foto de frasco y caja juntos (testers); `cut` son contornos en
// píxeles de la foto (`[[[x, y], …], …]`) para sacarle un fondo de color o carteles. Con `parts`
// (`[{ "bottle", "cut", "height" }]`, en vez de `bottle`) se arman lado a lado fotos distintas.
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { isAbsolute, join, resolve } from "node:path";
import sharp, { type OverlayOptions } from "sharp";
import { APPROVED_COVERS, PENDING_COVERS, RESOLVED_SHEET_ITEMS } from "../src/config/covers.ts";
import { composeCover, cutOut, sideBySide, WITH_BOX, type Outline } from "./covers/compose.ts";
import { pendingSource, resolveImagesDir } from "./covers/paths.ts";
import { labelLines, sheetEntries } from "./covers/sheet.ts";

const args = process.argv.slice(2);
const imagesDir = resolveImagesDir(args, process.env);
const outDir = join(imagesDir, "Catalogo", "_nuevas");
/** Portada existente de la que se toman los tres decants. */
const decantSourceFile = join(imagesDir, "Catalogo", "9PM BLACK.png");

type Source = { bottle: string; cut?: Outline[] };
type Job = {
  slug: string;
  keep?: boolean;
  withBox?: boolean;
} & (Source | { parts: (Source & { height: number })[] });

async function load({ bottle, cut }: Source): Promise<Buffer> {
  const photo = await readFile(isAbsolute(bottle) ? bottle : join(imagesDir, bottle));
  return cut ? cutOut(photo, cut) : photo;
}

await mkdir(outDir, { recursive: true });
const jobsIndex = args.indexOf("--jobs");
if (jobsIndex >= 0) {
  const jobs = JSON.parse(await readFile(resolve(args[jobsIndex + 1] ?? ""), "utf8")) as Job[];
  for (const job of jobs) {
    const pending = PENDING_COVERS[job.slug];
    if (!pending) throw new Error(`${job.slug} no está en PENDING_COVERS.`);
    const bytes =
      "parts" in job
        ? await sideBySide(
            await Promise.all(
              job.parts.map(async (part) => ({ photo: await load(part), height: part.height })),
            ),
          )
        : await load(job);
    const image = job.keep
      ? await sharp(bytes).png().toBuffer()
      : await composeCover(
          bytes,
          pending.kind === "decant" ? await readFile(decantSourceFile) : undefined,
          job.withBox ? WITH_BOX : undefined,
        );
    await writeFile(pendingSource(imagesDir, job.slug), image);
  }
  console.log(`Portadas escritas: ${jobs.length}.`);
}

const CELL = 360;
const COLUMNS = 5;
const LINE = 16;

const escape = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;");

const entries = sheetEntries({
  pending: PENDING_COVERS,
  resolved: RESOLVED_SHEET_ITEMS,
  approved: APPROVED_COVERS,
  source: (slug) => pendingSource(imagesDir, slug),
  exists: existsSync,
}).map((entry) => ({ ...entry, lines: labelLines(entry.item, entry.slug, entry.note) }));
// La franja de texto crece hasta que entre la nota más larga: nada queda cortado.
const label = 14 + LINE * Math.max(1, ...entries.map((entry) => entry.lines.length));
const layers: OverlayOptions[] = [];
for (const [index, { image, mark, lines }] of entries.entries()) {
  const left = (index % COLUMNS) * CELL;
  const top = Math.floor(index / COLUMNS) * (CELL + label);
  layers.push({
    input: image
      ? await sharp(image)
          .resize(CELL - 4, CELL - 4, { fit: "contain", background: "#ffffff" })
          .png()
          .toBuffer()
      : Buffer.from(
          `<svg width="${CELL - 4}" height="${CELL - 4}"><rect width="100%" height="100%" fill="#ffffff"/></svg>`,
        ),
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
  const text = lines
    .map(
      (line, n) =>
        `<text x="6" y="${15 + n * LINE}" font-family="Arial" font-size="13">${escape(line)}</text>`,
    )
    .join("");
  layers.push({
    input: Buffer.from(
      `<svg width="${CELL}" height="${label}"><rect width="100%" height="100%" fill="#f2efe8"/>${text}</svg>`,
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
      height: Math.ceil(entries.length / COLUMNS) * (CELL + label),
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
