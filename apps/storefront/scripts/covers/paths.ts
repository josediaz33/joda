// Dónde viven las portadas (WP-S10). `joda-images` es la carpeta de José, fuera del repo;
// `apps/storefront/covers/` son las WebP ya optimizadas, versionadas.
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { CoverKind } from "../../src/config/covers.ts";

export const COVERS_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "covers");

/** `--images <ruta>`, luego `JODA_IMAGES_DIR`, luego la carpeta local de José. */
export function resolveImagesDir(
  args: readonly string[],
  env: Record<string, string | undefined>,
): string {
  const index = args.indexOf("--images");
  const flag = index >= 0 ? args[index + 1] : undefined;
  return flag || env.JODA_IMAGES_DIR?.trim() || join(homedir(), "Desktop", "joda-images");
}

const SUFFIX: Record<CoverKind, string> = { decant: "", sealed: ".sellado", bottle: ".frasco" };

export function masterName(slug: string, kind: CoverKind): string {
  return `${slug}${SUFFIX[kind]}.webp`;
}

/** Portada pendiente tal como la deja `storefront:compose-cover` para que José la apruebe. */
export function pendingSource(imagesDir: string, slug: string): string {
  return join(imagesDir, "Catalogo", "_nuevas", `${slug}.png`);
}
