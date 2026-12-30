import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ACTIVE_CAMPAIGN, type OfferEntry } from "../../src/config/campaign.ts";
import { APPROVED_COVERS, COVERS, PENDING_COVERS } from "../../src/config/covers.ts";
import { MERGED_SLUGS } from "../../src/config/merged-slugs.ts";
import { PERFUME_CATEGORIES } from "../../src/config/perfume-categories.ts";
import { STATIC_PRODUCTS, type StaticProducts } from "../../src/config/static-products.ts";
import { resolveOffers } from "../../src/lib/campaign/offers.ts";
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

  const listEntry: OfferEntry = {
    key: "aventus",
    name: "Aventus",
    beforePyg: "250000",
    offerPyg: "200000",
    target: { slug: SLUG, format: "sealed", volumeMl: 0, concentration: "Eau de Toilette" },
    photo: null,
  };
  const listEdt: StaticProducts = {
    [SLUG]: { ...offer(null, "250000")[SLUG]!, concentration: "EDT" },
  };

  it("una oferta sin tamaño sigue aplicando cuando el v2 carga el tamaño", () => {
    const result = build([sealedRow({ sellingPricePYG: 300000 })], listEdt);
    const { applied } = resolveOffers(result.catalog.products, [listEntry]);
    expect(applied.map((o) => [o.id, o.offerPyg])).toEqual([[`${SLUG}-sealed-100`, "200000"]]);
  });

  it("no dice que se puede borrar si al borrarla cambia la concentración que exige la oferta", () => {
    const result = build([sealedRow({ sellingPricePYG: 250000 })], listEdt);
    expect(result.report.static.deletable).toEqual([]);
    expect(result.report.static.attention).toEqual([
      `${SLUG} · sealed: precio y stock ya coinciden, pero el v2 dice EDP y la lista EDT: corregilo en el v2 antes de borrar la línea`,
    ]);
  });

  it("si el nombre del v2 dice el tamaño de la lista, es el mismo formato y sale una sola vez", () => {
    const sealed = sealedRow({ id: 6, name: "Aventus 105 ML", sizeML: "100" });
    const result = build([perfumeRow(), sealed], offer(105, "250000"), {
      "creed-aventus-105-ml": SLUG,
    });
    const bottles = perfume(result).variants.filter((v) => v.format === "sealed");
    expect(bottles.map((v) => [v.id, v.volumeMl, v.pricePyg])).toEqual([
      [`${SLUG}-sealed-105`, 105, "250000"],
    ]);
    expect(result.report.static.attention).toHaveLength(1);
    expect(result.report.static.deletable).toEqual([]);
  });

  it("avisa cuando el v2 trae otro tamaño y salen dos formatos", () => {
    const result = build([sealedRow({ sizeML: 50 })], offer(100, "250000"));
    expect(perfume(result).variants.map((v) => v.volumeMl)).toEqual([50, 100]);
    expect(result.report.static.attention).toEqual([
      `${SLUG} · sealed: el v2 trae 50 ml y la lista 100 ml: salen los dos formatos; revisá el tamaño en el v2 o en la línea`,
    ]);
  });

  it("sin tamaño en la lista y con varios en el v2, no pisa ninguno y avisa", () => {
    const rows = [sealedRow({ sizeML: 50 }), sealedRow({ id: 7, sizeML: 100 })];
    const result = build(rows, offer(null, "250000"));
    expect(perfume(result).variants.map((v) => v.pricePyg)).toEqual(["1200000", "1200000"]);
    expect(result.report.static.attention).toHaveLength(1);
    expect(resolveOffers(result.catalog.products, [listEntry]).applied).toEqual([]);
  });

  it("sin tamaño en la lista y con varios en el v2, aplica al que está al precio de la lista", () => {
    const rows = [
      sealedRow({ sizeML: 50 }),
      sealedRow({ id: 7, sizeML: 100, sellingPricePYG: 250000 }),
    ];
    const result = build(rows, listEdt);
    const { applied } = resolveOffers(result.catalog.products, [listEntry]);
    expect(applied.map((o) => o.id)).toEqual([`${SLUG}-sealed-100`]);
    expect(result.report.static.overridden).toEqual([]);
  });

  it("no dice que se puede borrar si sin la línea pasaría a «Últimas unidades»", () => {
    const result = build(
      [sealedRow({ sellingPricePYG: 250000, stockSealed: 1 })],
      offer(100, "250000"),
    );
    expect(result.report.static.deletable).toEqual([]);
  });

  it("no dice que se puede borrar un set: sin la línea dejaría de decir «Set»", () => {
    const set: StaticProducts = {
      [SLUG]: {
        brand: "Creed",
        name: "Aventus",
        formats: [{ format: "sealed", volumeMl: null, label: "Set", pricePyg: "250000" }],
      },
    };
    const result = build([sealedRow({ sellingPricePYG: 250000 })], set);
    expect(result.report.static.deletable).toEqual([]);
  });

  it("compara cada línea con todas las fichas publicadas, aunque su ficha ya esté en el v2", () => {
    const tester = sealedRow({ id: 5, type: "tester", name: "TESTER Aventus" });
    const rows = [perfumeRow(NO_PRICE), tester];
    expect(build(rows, consult).report.static.possibleDuplicates).toEqual([
      `${SLUG} se parece a creed-tester-aventus`,
    ]);
    const merged = build(rows, consult, { "creed-tester-aventus": SLUG });
    expect(merged.report.static.possibleDuplicates).toEqual([]);
  });

  it("avisa un posible duplicado si el v2 lo tiene con la concentración en el nombre", () => {
    const result = build([sealedRow({ name: "Aventus EDP" })], offer(100, "250000"));
    expect(result.report.static.possibleDuplicates).toEqual([
      `${SLUG} se parece a creed-aventus-edp`,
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
  // Las líneas se borran a medida que el v2 las cubre: no se exige una cantidad.
  it("cada línea con precio es una oferta de la campaña al precio «antes»", () => {
    const stray = Object.entries(STATIC_PRODUCTS).flatMap(([slug, product]) =>
      product.formats.flatMap((format) =>
        format.format === "decant" ||
        ACTIVE_CAMPAIGN.offers.some(
          (entry) =>
            entry.beforePyg === format.pricePyg &&
            entry.target?.slug === slug &&
            entry.target.format === format.format &&
            entry.target.volumeMl === (format.volumeMl ?? 0),
        )
          ? []
          : [`${slug} · ${format.format}`],
      ),
    );
    expect(stray).toEqual([]);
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

  it("no quedan portadas de fichas que ya se unieron a otra", () => {
    const covers = [...Object.keys(COVERS), ...Object.keys(PENDING_COVERS), ...APPROVED_COVERS];
    expect(covers.filter((slug) => slug in MERGED_SLUGS)).toEqual([]);
  });

  it("cada ficha unida redirige su dirección vieja en Cloudflare Pages", () => {
    const redirects = readFileSync(join(__dirname, "..", "..", "public", "_redirects"), "utf8");
    expect(redirects.trim().split(/\r?\n/)).toEqual(
      Object.entries(MERGED_SLUGS).map(([from, to]) => `/perfumes/${from} /perfumes/${to} 301`),
    );
  });
});
