import { describe, expect, it } from "vitest";
import { LABEL_COLUMNS, labelLines, sheetEntries, type SheetSources } from "./sheet.ts";

const sources = (present: string[], extra: Partial<SheetSources> = {}): SheetSources => ({
  pending: {
    abierta: { item: 3, kind: "decant", note: "Compuesta." },
    aprobada: { item: 1, kind: "sealed", note: "Compuesta." },
  },
  resolved: [
    { item: 2, slug: "resuelta", note: "Publicada." },
    { item: 4, slug: "vieja", note: "Ver el ítem 3.", replacedBy: 3 },
  ],
  approved: ["aprobada"],
  source: (slug) => `_nuevas/${slug}.png`,
  exists: (path) => present.some((slug) => path === `_nuevas/${slug}.png`),
  ...extra,
});

describe("WP-S10 · hoja de contacto", () => {
  it("ordena por número y marca lo aprobado, resuelto y reemplazado", () => {
    const entries = sheetEntries(sources(["abierta", "aprobada", "resuelta", "vieja"]));
    expect(entries.map(({ item, mark, image }) => [item, mark, image])).toEqual([
      [1, "APROBADA", "_nuevas/aprobada.png"],
      [2, "RESUELTA", "_nuevas/resuelta.png"],
      [3, "", "_nuevas/abierta.png"],
      [4, "REEMPLAZADA", null],
    ]);
  });

  it("no exige el archivo de lo aprobado ni de lo resuelto", () => {
    const entries = sheetEntries(sources(["abierta"]));
    expect(entries.map((entry) => entry.image)).toEqual([null, null, "_nuevas/abierta.png", null]);
  });

  it("sí exige el de una portada que espera respuesta", () => {
    expect(() => sheetEntries(sources(["aprobada"]))).toThrow("_nuevas/abierta.png");
  });

  it("una nota larga queda entera, en líneas que entran en la celda", () => {
    const note = "Publicada «VALENTINO.png»: es Uomo Born in Roma Intense. ".repeat(3).trim();
    const lines = labelLines(22, "valentino-born-in-roma-intense", note);
    expect(lines.filter((line) => line.trimEnd().length > LABEL_COLUMNS)).toEqual([]);
    expect(lines.slice(1).join("")).toBe(note);
  });
});
