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
  return {
    src: url(main.file),
    srcSet: variants.map((variant) => `${url(variant.file)} ${variant.width}w`).join(", "),
    width: main.width,
    height: main.height,
  };
}
