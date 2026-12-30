import { readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  APPROVED_COVERS,
  COVERS,
  type CoverKind,
  PENDING_COVERS,
  RESOLVED_SHEET_ITEMS,
} from "../../src/config/covers.ts";
import { NAME_OVERRIDES } from "../../src/config/name-overrides.ts";
import { PERFUME_CATEGORIES } from "../../src/config/perfume-categories.ts";
import { STATIC_PRODUCTS } from "../../src/config/static-products.ts";
import { COVERS_DIR, isDecantCover, masterName } from "./paths.ts";

const slugs = [...Object.keys(COVERS), ...Object.keys(PENDING_COVERS)];
const confirmed = Object.entries(COVERS).flatMap(([slug, cover]) =>
  Object.keys(cover).map((kind) => masterName(slug, kind as CoverKind)),
);
const approved = APPROVED_COVERS.map((slug) =>
  masterName(slug, PENDING_COVERS[slug]?.kind ?? "decant"),
);
const files = Object.values(COVERS).flatMap((cover) => Object.values(cover));

describe("WP-S10 · configuración de portadas", () => {
  it("cada corrección de nombre apunta a un slug existente", () => {
    const unknown = Object.keys(NAME_OVERRIDES).filter((slug) => !(slug in PERFUME_CATEGORIES));
    expect(unknown).toEqual([]);
  });

  it("cada slug existe en el catálogo de perfumes", () => {
    expect(slugs.filter((slug) => !(slug in PERFUME_CATEGORIES))).toEqual([]);
  });

  it("ninguna portada está a la vez confirmada y pendiente", () => {
    const both = Object.entries(PENDING_COVERS).filter(([slug, p]) => COVERS[slug]?.[p.kind]);
    expect(both).toEqual([]);
  });

  it("los números de la hoja de contacto no se repiten ni dejan huecos", () => {
    const items = [...Object.values(PENDING_COVERS), ...RESOLVED_SHEET_ITEMS].map((p) => p.item);
    expect(items.sort((a, b) => a - b)).toEqual(Array.from(items, (_, index) => index + 1));
  });

  it("solo se aprueba lo que está pendiente", () => {
    expect(APPROVED_COVERS.filter((slug) => !(slug in PENDING_COVERS))).toEqual([]);
  });

  it("las rutas son relativas a joda-images", () => {
    expect(files.filter((file) => /^([A-Za-z]:|\/|\\)|\.\./.test(file))).toEqual([]);
  });

  it("hay una WebP versionada por portada confirmada, y ninguna de una pendiente sin aprobar", () => {
    const versioned = readdirSync(COVERS_DIR);
    expect(confirmed.filter((name) => !versioned.includes(name))).toEqual([]);
    expect(versioned.filter((name) => ![...confirmed, ...approved].includes(name))).toEqual([]);
  });
});

describe("WP-S23 · ningún producto sin foto", () => {
  const publishedKinds = (slug: string) => [
    ...Object.keys(COVERS[slug] ?? {}),
    ...(APPROVED_COVERS.includes(slug) ? [PENDING_COVERS[slug]?.kind] : []),
  ];

  /** Sin foto hasta que José responda (decisiones/WP-S23.md). */
  const WAITING = ["l-affair-alora-edp"];
  const loaded = Object.entries(STATIC_PRODUCTS).filter(([slug]) => !WAITING.includes(slug));

  it("cada producto cargado a mano tiene portada de tarjeta", () => {
    const missing = loaded.filter(
      ([slug]) => !publishedKinds(slug).some((kind) => kind === "decant" || kind === "sealed"),
    );
    expect(missing).toEqual([]);
  });

  it("el que vende decants cargado a mano tiene la portada con decants", () => {
    const missing = loaded
      .filter(([, product]) => product.formats.some(({ format }) => format === "decant"))
      .filter(([slug]) => !publishedKinds(slug).includes("decant"));
    expect(missing).toEqual([]);
  });

  it("al frasco que sale de su portada de decants se lo recorta", () => {
    expect(isDecantCover("a", "Catalogo/A.png", "Catalogo/A.png")).toBe(true);
    expect(isDecantCover("a", "Catalogo/_nuevas/a.png", undefined)).toBe(true);
    expect(isDecantCover("a", "Fotos Catalogo Joda/A.png", "Catalogo/A.png")).toBe(false);
    expect(isDecantCover("a", "Fotos Catalogo Joda/A.png", undefined)).toBe(false);
  });
});
