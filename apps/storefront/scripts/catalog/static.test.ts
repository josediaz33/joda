import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ACTIVE_CAMPAIGN } from "../../src/config/campaign.ts";
import { MERGED_SLUGS } from "../../src/config/merged-slugs.ts";
import { PERFUME_CATEGORIES } from "../../src/config/perfume-categories.ts";
import { STATIC_PRODUCTS, type StaticProducts } from "../../src/config/static-products.ts";
import type { Perfume } from "../../src/lib/catalog/types.ts";
import { buildCatalog, slugify, type Curation } from "./build.ts";
import { perfumeRow, sealedRow, type Row } from "./fixtures.ts";

const SLUG = "creed-aventus";
const NO_PRICE: Row = { price3ML: undefined, price5ML: undefined, price10ML: undefined };

function build(rows: Row[], products: StaticProducts, merged: Curation["merged"] = {}) {
  return buildCatalog(
    { products: rows, imageIds: new Set() },
    {},
    undefined,
    {},
    {
      products,
      merged,
    },
  );
}

const consult: StaticProducts = {
  [SLUG]: { brand: "Creed", name: "Aventus", formats: [{ format: "decant", pricePyg: null }] },
};
const offer = (volumeMl: number | null, pricePyg: string): StaticProducts => ({
  [SLUG]: {
    brand: "Creed",
    name: "Aventus",
    formats: [{ format: "sealed", volumeMl, pricePyg }],
  },
});
const perfume = (result: ReturnType<typeof build>) => result.catalog.products[0] as Perfume;

describe("WP-S22 · un decant sin precio dice «Consultar precio» (ADR-027)", () => {
  it("completa la ficha del v2 sin duplicarla y sin precio", () => {
    const result = build([perfumeRow(NO_PRICE)], consult);
    expect(result.catalog.products).toHaveLength(1);
    expect(perfume(result).variants).toEqual([
      {
        id: `${SLUG}-decant`,
        format: "decant",
        label: "Decant",
        volumeMl: 0,
        pricePyg: null,
        pricePerMlPyg: null,
        availability: "consult",
      },
    ]);
    expect(result.report.decantPerfumes).toBe(1);
    expect(result.report.consultDecants).toBe(1);
    expect(result.report.excludedDecants).toEqual([]);
  });

  it("cuando el v2 trae el precio, gana el v2 y avisa que la línea se puede borrar", () => {
    const result = build([perfumeRow()], consult);
    expect(perfume(result).variants.map((v) => v.pricePyg)).toEqual(["30000", "45000", "80000"]);
    expect(result.report.consultDecants).toBe(0);
    expect(result.report.static.deletable).toEqual([`${SLUG} · decant: el v2 ya trae precio`]);
  });

  it("si el v2 oculta sus decants, no se agrega", () => {
    const result = build(
      [perfumeRow({ ...NO_PRICE, catalogVisible: false }), sealedRow()],
      consult,
    );
    expect(perfume(result).variants.map((v) => v.format)).toEqual(["sealed"]);
    expect(result.report.static.hidden).toEqual([`${SLUG} · decant: oculto en el v2`]);
  });
});

describe("WP-S22 · en los productos de la lista de ofertas la lista le gana al v2", () => {
  it("pone el «antes» y «Disponible» sobre el formato del v2 sin stock, sin duplicarlo", () => {
    const result = build(
      [sealedRow({ sellingPricePYG: 200000, stockSealed: 0 })],
      offer(100, "250000"),
    );
    expect(perfume(result).variants).toEqual([
      {
        id: `${SLUG}-sealed-100`,
        format: "sealed",
        label: "Sellado 100 ml",
        volumeMl: 100,
        pricePyg: "250000",
        pricePerMlPyg: "2500",
        availability: "available",
      },
    ]);
    expect(result.report.static.overridden).toEqual([
      `${SLUG} · sealed: la lista (250000) le gana al v2 (200000)`,
    ]);
    expect(result.report.static.deletable).toEqual([]);
  });

  it("avisa que la línea se puede borrar cuando el v2 ya trae el mismo precio y stock", () => {
    const result = build([sealedRow({ sellingPricePYG: 250000 })], offer(100, "250000"));
    expect(result.report.static.deletable).toEqual([
      `${SLUG} · sealed: el v2 ya trae el mismo precio y stock`,
    ]);
  });

  it("sin tamaño en la lista usa el del v2, y sin v2 no inventa ml ni precio por ml", () => {
    const fromV2 = build([sealedRow({ sizeML: 90 })], offer(null, "250000"));
    expect(perfume(fromV2).variants.map((v) => v.label)).toEqual(["Sellado 90 ml"]);
    const alone = build([], offer(null, "250000"));
    expect(perfume(alone).variants).toMatchObject([
      { id: `${SLUG}-sealed`, label: "Sellado", volumeMl: 0, pricePerMlPyg: null },
    ]);
    expect(alone.report.static.onlyStatic).toEqual([SLUG]);
  });

  it("avisa un posible duplicado si el v2 lo tiene con la concentración en el nombre", () => {
    const result = build([sealedRow({ name: "Aventus EDP" })], offer(100, "250000"));
    expect(result.report.static.possibleDuplicates).toEqual([
      `${SLUG} se parece a creed-aventus-edp (v2)`,
    ]);
  });
});

describe("WP-S14 · el tester es un formato más de la misma ficha", () => {
  const tester = sealedRow({ id: 5, type: "tester", name: "TESTER Aventus", stockSealed: 1 });
  const merged = { "creed-tester-aventus": SLUG };

  it("junta las filas en la ficha que queda, con su nombre, y la vieja desaparece", () => {
    const result = build([perfumeRow(), tester], {}, merged);
    expect(result.catalog.products.map((p) => [p.slug, p.name])).toEqual([[SLUG, "Aventus"]]);
    expect(perfume(result).variants.map((v) => v.format)).toEqual([
      "decant",
      "decant",
      "decant",
      "tester",
    ]);
  });

  it("el sellado de la ficha unida cuenta para el decant (antes se perdía)", () => {
    const sealed = sealedRow({ id: 6, name: "Aventus Sellado", stockSealed: 1 });
    const rows = [perfumeRow({ stockOpenML: 0 }), sealed];
    const result = build(rows, {}, { "creed-aventus-sellado": SLUG });
    expect(perfume(result).variants.find((v) => v.volumeMl === 3)?.availability).toBe("available");
  });
});

describe("WP-S22 · la configuración real es consistente", () => {
  it("cada oferta de la campaña tiene su formato cargado al precio «antes»", () => {
    const missing = ACTIVE_CAMPAIGN.offers.filter((entry) => {
      const target = entry.target;
      if (!target) return true;
      const format = STATIC_PRODUCTS[target.slug]?.formats.find(
        (candidate) =>
          candidate.format === target.format &&
          (candidate.format === "decant" || (candidate.volumeMl ?? 0) === target.volumeMl),
      );
      return format?.pricePyg !== entry.beforePyg;
    });
    expect(missing).toEqual([]);
  });

  it("hay 32 formatos de oferta y 15 decants sin precio", () => {
    const formats = Object.values(STATIC_PRODUCTS).flatMap((product) => product.formats);
    expect(formats.filter((format) => format.format !== "decant")).toHaveLength(32);
    expect(formats.filter((format) => format.format === "decant")).toHaveLength(15);
  });

  it("cada clave es el slug de su marca y nombre, y tiene género y tipo", () => {
    const entries = Object.entries(STATIC_PRODUCTS);
    expect(
      entries.filter(([slug, p]) => slugify(`${p.brand} ${p.name}`) !== slug).map(([slug]) => slug),
    ).toEqual([]);
    expect(entries.filter(([slug]) => !(slug in PERFUME_CATEGORIES)).map(([slug]) => slug)).toEqual(
      [],
    );
  });

  it("ninguna ficha unida vuelve como producto estático o como destino de sí misma", () => {
    const gone = Object.keys(MERGED_SLUGS);
    expect(gone.filter((slug) => slug in STATIC_PRODUCTS)).toEqual([]);
    expect(Object.values(MERGED_SLUGS).filter((slug) => gone.includes(slug))).toEqual([]);
  });

  it("cada ficha unida redirige su dirección vieja en Cloudflare Pages", () => {
    const redirects = readFileSync(join(__dirname, "..", "..", "public", "_redirects"), "utf8");
    expect(redirects.trim().split(/\r?\n/)).toEqual(
      Object.entries(MERGED_SLUGS).map(([from, to]) => `/perfumes/${from} /perfumes/${to} 301`),
    );
  });
});
