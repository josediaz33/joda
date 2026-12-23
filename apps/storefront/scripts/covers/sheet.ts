// Qué muestra la hoja de contacto (WP-S10). Lógica pura: la existencia de los archivos se inyecta.
import type { PendingCovers, ResolvedSheetItem } from "../../src/config/covers.ts";

export type SheetEntry = {
  item: number;
  slug: string;
  note: string;
  mark: "" | "APROBADA" | "RESUELTA" | "REEMPLAZADA";
  /** `null`: la celda sale en blanco. */
  image: string | null;
};

export type SheetSources = {
  pending: PendingCovers;
  resolved: readonly ResolvedSheetItem[];
  approved: readonly string[];
  source: (slug: string) => string;
  exists: (path: string) => boolean;
};

/**
 * Cada ítem conserva su número: lo aprobado o resuelto queda marcado, no desaparece. Solo lo que
 * espera respuesta exige su archivo; un ítem reemplazado no muestra imagen, porque el archivo con
 * ese nombre ya es el del ítem nuevo.
 */
export function sheetEntries(sources: SheetSources): SheetEntry[] {
  const { pending, resolved, approved, source, exists } = sources;
  const available = (slug: string) => (exists(source(slug)) ? source(slug) : null);
  const open = Object.entries(pending).map(([slug, { item, note }]): SheetEntry => {
    const image = available(slug);
    const mark = approved.includes(slug) ? "APROBADA" : "";
    if (!mark && !image) throw new Error(`Falta ${source(slug)}: componela con --jobs.`);
    return { item, slug, note, mark, image };
  });
  const closed = resolved.map(({ item, slug, note, replacedBy }): SheetEntry => {
    if (replacedBy !== undefined) {
      return { item, slug, note, mark: "REEMPLAZADA", image: null };
    }
    return { item, slug, note, mark: "RESUELTA", image: available(slug) };
  });
  return [...open, ...closed].sort((a, b) => a.item - b.item);
}

/** Parte un texto en líneas cortas para el SVG (sin ajuste automático), sin perder nada. */
function wrap(value: string, size: number): string[] {
  return value.match(new RegExp(`.{1,${size}}(\\s|$)|.{1,${size}}`, "g")) ?? [];
}

export const LABEL_COLUMNS = 46;

export function labelLines(item: number, slug: string, note: string): string[] {
  return [...wrap(`${item}. ${slug}`, LABEL_COLUMNS), ...wrap(note, LABEL_COLUMNS)];
}
