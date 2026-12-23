// Qué portada le toca a un perfume (WP-S10). Lógica pura: la existencia de los archivos se inyecta.
import type { CoverKind, Covers, PendingCovers } from "../../src/config/covers.ts";
import { join } from "node:path";
import { COVERS_DIR, masterName, pendingSource } from "./paths.ts";

export type CoverResolution =
  | { status: "ready"; file: string }
  /** Hay portada, pero falta la aprobación de José (o el archivo aprobado no está a mano). */
  | { status: "pending" }
  | { status: "none"; reason: NoCoverReason };

export type NoCoverReason =
  | "sin portada configurada"
  | "la portada configurada es para otro tipo de venta"
  | "falta la WebP versionada";

export type CoverSources = {
  covers: Covers;
  pending: PendingCovers;
  approved: readonly string[];
  imagesDir: string;
  exists: (path: string) => boolean;
  coversDir?: string;
};

/**
 * La portada con tres decants solo sirve a un perfume que vende decants, y la foto de sellado solo
 * a uno que no: `kind` sale de las variantes del producto, nunca del nombre del archivo.
 */
export function resolveCover(
  slug: string,
  kind: CoverKind,
  sources: CoverSources,
): CoverResolution {
  const master = join(sources.coversDir ?? COVERS_DIR, masterName(slug, kind));
  if (sources.covers[slug]?.[kind]) {
    return sources.exists(master)
      ? { status: "ready", file: master }
      : { status: "none", reason: "falta la WebP versionada" };
  }
  if (sources.pending[slug]?.kind !== kind) {
    const other = sources.covers[slug] !== undefined || sources.pending[slug] !== undefined;
    return {
      status: "none",
      reason: other
        ? "la portada configurada es para otro tipo de venta"
        : "sin portada configurada",
    };
  }
  if (!sources.approved.includes(slug)) return { status: "pending" };
  // Aprobada: la versión ya importada o, en la máquina de José, la de `_nuevas`.
  const file = [master, pendingSource(sources.imagesDir, slug)].find((path) =>
    sources.exists(path),
  );
  return file ? { status: "ready", file } : { status: "pending" };
}
