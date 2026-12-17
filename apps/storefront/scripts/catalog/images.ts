// Variantes responsivas de las fotos (WP-S01, ADR-027). Sin servidor no hay
// optimizador de imágenes de Next: acá se generan webp de varios anchos.
// `sharp` no conserva metadatos por defecto (EXIF, GPS), y así queda: el sitio
// publica píxeles, nada más.
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";
import type { ProductImage } from "../../src/lib/catalog/types.ts";

export const IMAGE_WIDTHS = [240, 480, 800] as const;
const WEBP_QUALITY = 78;
/** Variante que va en `src` (el resto en `srcSet`): la mayor hasta este ancho. */
const SRC_MAX_WIDTH = 480;

/** Lado (px) de la miniatura sobre la que se muestrea el fondo: alcanza para ver el borde y es barato. */
const SAMPLE_SIZE = 48;
/** Distancia máxima (por canal) a la mediana para que un píxel del borde cuente como «el mismo fondo». */
const BACKGROUND_TOLERANCE = 18;
/** Fracción mínima del borde que tiene que coincidir: si no, la foto no tiene un fondo liso y se descarta. */
const BACKGROUND_MIN_SHARE = 0.9;

const median = (values: number[]) =>
  [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] as number;

/**
 * Color de fondo de una foto, como `#rrggbb`, o `null` si el borde no es liso (degradado, sombra,
 * escena). Sirve para que el marco de la foto se funda con ella cuando no es cuadrada (WP-S02b):
 * es solo un color derivado de los píxeles del borde, ningún dato del producto ni del v2.
 */
export async function sampleBackground(bytes: Buffer): Promise<string | null> {
  const { data, info } = await sharp(bytes)
    .rotate()
    .resize({ width: SAMPLE_SIZE, height: SAMPLE_SIZE, fit: "inside" })
    .flatten({ background: "#ffffff" })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { width, height, channels } = info;
  const border: number[][] = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (x !== 0 && y !== 0 && x !== width - 1 && y !== height - 1) continue;
      const i = (y * width + x) * channels;
      border.push([data[i] as number, data[i + 1] as number, data[i + 2] as number]);
    }
  }
  const mid = [0, 1, 2].map((c) => median(border.map((pixel) => pixel[c] as number)));
  const close = border.filter((pixel) =>
    pixel.every((value, c) => Math.abs(value - (mid[c] as number)) <= BACKGROUND_TOLERANCE),
  );
  if (close.length / border.length < BACKGROUND_MIN_SHARE) return null;
  const hex = [0, 1, 2].map((c) =>
    Math.round(close.reduce((sum, pixel) => sum + (pixel[c] as number), 0) / close.length)
      .toString(16)
      .padStart(2, "0"),
  );
  return `#${hex.join("")}`;
}

export type ImageOptions = {
  slug: string;
  bytes: Buffer;
  /** Carpeta física donde se escriben los webp. */
  outDir: string;
  /** Prefijo público de las URL, p. ej. `/catalog-img`. */
  publicBase: string;
};

/**
 * Genera las variantes webp de una foto. Nunca agranda: si la original es más
 * chica que un ancho, ese ancho se omite (y si es más chica que todos, queda
 * una sola variante del tamaño original).
 */
export async function writeImageVariants(options: ImageOptions): Promise<ProductImage> {
  const { slug, bytes, outDir, publicBase } = options;
  await mkdir(outDir, { recursive: true });
  const variants: { width: number; height: number; file: string }[] = [];
  const seen = new Set<number>();
  for (const width of IMAGE_WIDTHS) {
    const { data, info } = await sharp(bytes)
      .rotate() // respeta la orientación EXIF antes de que los metadatos se descarten
      .resize({ width, withoutEnlargement: true })
      .webp({ quality: WEBP_QUALITY })
      .toBuffer({ resolveWithObject: true });
    if (seen.has(info.width)) continue;
    seen.add(info.width);
    const file = `${slug}-${info.width}.webp`;
    await writeFile(join(outDir, file), data);
    variants.push({ width: info.width, height: info.height, file });
  }
  variants.sort((a, b) => a.width - b.width);
  const main =
    [...variants].reverse().find((variant) => variant.width <= SRC_MAX_WIDTH) ??
    (variants[0] as (typeof variants)[number]);
  const url = (file: string) => `${publicBase}/${file}`;
  const background = await sampleBackground(bytes);
  return {
    src: url(main.file),
    srcSet: variants.map((variant) => `${url(variant.file)} ${variant.width}w`).join(", "),
    width: main.width,
    height: main.height,
    ...(background ? { background } : {}),
  };
}
