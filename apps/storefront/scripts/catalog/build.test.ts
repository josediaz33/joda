import { describe, expect, it } from "vitest";
import type { Perfume, Watch } from "../../src/lib/catalog/types.ts";
import { buildCatalog, pricePerMl, slugify } from "./build.ts";
import { CATEGORIES, perfumeRow, sealedRow, watchRow, type Row } from "./fixtures.ts";

function build(products: Row[], imageIds: string[] = []) {
  return buildCatalog({ products, categories: CATEGORIES, imageIds: new Set(imageIds) });
}

describe("WP-S01 · visibilidad: solo productos con catalogVisible", () => {
  it("omite lo no marcado, lo marcado en falso y lo sin marca", () => {
    const { catalog, report } = build([
      perfumeRow({ id: 1, name: "Visible" }),
      perfumeRow({ id: 2, name: "Oculto", catalogVisible: false }),
      perfumeRow({ id: 3, name: "Sin marca", catalogVisible: undefined }),
    ]);
    expect(catalog.products.map((p) => p.name)).toEqual(["Visible"]);
    expect(report.skipped.notVisible).toBe(2);
  });

  it("no usa precios ni existencias de una fila oculta del mismo perfume", () => {
    const { catalog } = build([
      perfumeRow({ id: 1 }),
      sealedRow({ id: 2, catalogVisible: false, sellingPricePYG: 999000 }),
    ]);
    const perfume = catalog.products[0] as Perfume;
    expect(perfume.variants.map((v) => v.format)).toEqual(["decant", "decant", "decant"]);
  });

  it("deja afuera un perfume sin ningún formato con precio", () => {
    const { catalog, report } = build([
      perfumeRow({ price3ML: 0, price5ML: undefined, price10ML: null }),
    ]);
    expect(catalog.products).toEqual([]);
    expect(report.skipped.perfumeWithoutFormats).toBe(1);
  });

  it("deja afuera un reloj sin precio y las categorías que no son perfume ni reloj", () => {
    const { catalog, report } = build([
      watchRow({ id: 1, sellingPricePYG: 0 }),
      perfumeRow({ id: 2, name: "Caja", category: "general" }),
    ]);
    expect(catalog.products).toEqual([]);
    expect(report.skipped.watchWithoutPrice).toBe(1);
    expect(report.skipped.otherKind).toBe(1);
  });
});

describe("WP-S01 · formatos y precio por ml en enteros", () => {
  it("une las filas del mismo perfume en una sola ficha con decants y frasco", () => {
    const { catalog } = build([perfumeRow({ id: 1 }), sealedRow({ id: 2 })]);
    expect(catalog.products).toHaveLength(1);
    const perfume = catalog.products[0] as Perfume;
    expect(perfume.variants.map((v) => [v.format, v.volumeMl, v.pricePyg])).toEqual([
      ["decant", 3, "30000"],
      ["decant", 5, "45000"],
      ["decant", 10, "80000"],
      ["sealed", 100, "1200000"],
    ]);
  });

  it("calcula el precio por ml como entero con la mitad hacia arriba", () => {
    expect(pricePerMl(20000, 3)).toBe(6667n);
    expect(pricePerMl(45000, 5)).toBe(9000n);
    expect(pricePerMl(1250000, 100)).toBe(12500n);
    expect(pricePerMl(1, 2)).toBe(1n);
    const perfume = build([perfumeRow({ price3ML: 20000 })]).catalog.products[0] as Perfume;
    expect(perfume.variants[0]?.pricePerMlPyg).toBe("6667");
  });

  it("emite los precios como string de enteros, nunca como número ni decimal", () => {
    const perfume = build([perfumeRow({ price5ML: 45000.5 })]).catalog.products[0] as Perfume;
    expect(perfume.variants.map((v) => v.volumeMl)).toEqual([3, 10]);
    for (const v of perfume.variants) {
      expect(v.pricePyg).toMatch(/^\d+$/);
      expect(v.pricePerMlPyg).toMatch(/^\d+$/);
    }
  });

  it("rotula el tester aparte y no lo mezcla con el sellado", () => {
    const { catalog } = build([
      sealedRow({ id: 1, name: "TESTER Aventus", type: "tester", sellingPricePYG: 800000 }),
    ]);
    const tester = catalog.products[0] as Perfume;
    expect(tester.variants[0]).toMatchObject({ format: "tester", label: "Tester 100 ml" });
  });

  it("arma el reloj con su precio", () => {
    const watch = build([watchRow()]).catalog.products[0] as Watch;
    expect(watch).toMatchObject({ kind: "watch", brand: "Casio", pricePyg: "250000" });
  });
});

describe("WP-S01 · disponibilidad como estado público", () => {
  const availability = (rows: Row[]) =>
    (build(rows).catalog.products[0] as Perfume).variants.map((v) => v.availability);

  it("sellado: Disponible con 2 o más frascos, Últimas unidades con 1, Consultar con 0", () => {
    expect(availability([sealedRow({ stockSealed: 3 })])).toEqual(["available"]);
    expect(availability([sealedRow({ stockSealed: 1 })])).toEqual(["low"]);
    expect(availability([sealedRow({ stockSealed: 0 })])).toEqual(["consult"]);
  });

  it("decant: según los ml abiertos más los frascos sellados alcancen cada formato", () => {
    // 40 ml abiertos: 3 ml (≥9) y 5 ml (≥15) y 10 ml (≥30) disponibles.
    expect(availability([perfumeRow({ stockOpenML: 40 })])).toEqual([
      "available",
      "available",
      "available",
    ]);
    // 12 ml: el de 10 ml alcanza pero queda justo.
    expect(availability([perfumeRow({ stockOpenML: 12 })])).toEqual(["available", "low", "low"]);
    // 4 ml: el de 5 y el de 10 ml no alcanzan.
    expect(availability([perfumeRow({ stockOpenML: 4 })])).toEqual(["low", "consult", "consult"]);
  });

  it("decant: un frasco sellado cuenta por su tamaño; un tester no", () => {
    const withSealed = availability([
      perfumeRow({ id: 1, stockOpenML: 0 }),
      sealedRow({ id: 2, stockSealed: 1, sizeML: 100 }),
    ]);
    expect(withSealed.slice(0, 3)).toEqual(["available", "available", "available"]);
    const onlyTester = availability([
      perfumeRow({ id: 1, name: "X", stockOpenML: 0 }),
      sealedRow({ id: 2, name: "X", type: "tester", stockSealed: 5 }),
    ]);
    expect(onlyTester.slice(0, 3)).toEqual(["consult", "consult", "consult"]);
  });

  it("nunca emite un número de existencias en la salida", () => {
    const json = JSON.stringify(build([perfumeRow({ stockOpenML: 37, stockSealed: 11 })]).catalog);
    expect(json).not.toMatch(/stock|"37"|:37[,}]|:11[,}]/i);
  });
});

describe("WP-S01 · slugs estables y sin repetir", () => {
  it("normaliza acentos, símbolos y mayúsculas", () => {
    expect(slugify("Maison Francis Kurkdjian")).toBe("maison-francis-kurkdjian");
    expect(slugify("Eau d'Été & Más!")).toBe("eau-d-ete-y-mas");
    expect(slugify("¡¡¡")).toBe("");
  });

  it("deriva el slug de marca + nombre y no del id del v2", () => {
    const a = build([perfumeRow({ id: 1 })]).catalog.products[0];
    const b = build([perfumeRow({ id: 777 })]).catalog.products[0];
    expect(a?.slug).toBe("creed-aventus");
    expect(b?.slug).toBe(a?.slug);
  });

  it("desduplica de forma determinista por id del v2, sin importar el orden de las filas", () => {
    const rows = [
      perfumeRow({ id: 5, name: "Y EDP" }),
      perfumeRow({ id: 9, name: "Y-EDP" }),
      perfumeRow({ id: 2, name: "Y  edp" }),
    ];
    const slugs = (list: Row[]) =>
      Object.fromEntries(build(list).catalog.products.map((p) => [p.name, p.slug]));
    // «Y EDP» (id 5) y «Y  edp» (id 2; gana su nombre) son el mismo producto; «Y-EDP» choca con su slug.
    const forward = slugs(rows);
    expect(slugs([...rows].reverse())).toEqual(forward);
    expect(forward["Y edp"]).toBe("creed-y-edp");
    expect(forward["Y-EDP"]).toBe("creed-y-edp-2");
  });

  it("un producto nuevo no le quita el slug a uno existente, ni ocultar uno corre los demás", () => {
    const before = build([perfumeRow({ id: 1, name: "Hawas" })]).catalog.products;
    const after = build([
      perfumeRow({ id: 1, name: "Hawas" }),
      perfumeRow({ id: 50, name: "HAWAS" }),
      perfumeRow({ id: 60, name: "Hawas!" }),
    ]).catalog.products;
    expect(before.map((p) => p.slug)).toEqual(["creed-hawas"]);
    expect(after.map((p) => p.slug).sort()).toEqual(["creed-hawas", "creed-hawas-2"]);
    const hidden = build([
      perfumeRow({ id: 1, name: "Hawas", catalogVisible: false }),
      perfumeRow({ id: 60, name: "Hawas!" }),
    ]).catalog.products;
    expect(hidden.map((p) => p.slug)).toEqual(["creed-hawas-2"]);
  });

  it("repetir la corrida da exactamente la misma salida", () => {
    const rows = [perfumeRow({ id: 1 }), sealedRow({ id: 2 }), watchRow({ id: 3 })];
    expect(JSON.stringify(build(rows))).toBe(JSON.stringify(build(rows)));
  });
});

describe("WP-S01 · categorías, imagen y orden", () => {
  it("emite solo las categorías usadas, con su nombre público", () => {
    const { catalog } = build([
      perfumeRow({ categoryIds: ["femenino", "masculino", "inexistente"] }),
    ]);
    expect(catalog.categories.map((c) => c.id)).toEqual(["masculino", "femenino"]);
    expect(catalog.products[0]?.categories).toEqual(["masculino", "femenino"]);
  });

  it("pide la primera imagen existente y pone primero lo que tiene foto", () => {
    const { catalog, imageJobs, report } = build(
      [
        perfumeRow({ id: 1, name: "Sin foto", brand: "A" }),
        perfumeRow({ id: 2, name: "Con foto", brand: "Z", imageIds: ["no-existe", "img-1"] }),
      ],
      ["img-1"],
    );
    expect(imageJobs.get("z-con-foto")).toBe("img-1");
    expect(catalog.products.map((p) => p.name)).toEqual(["Con foto", "Sin foto"]);
    expect(report).toMatchObject({ withImage: 1, withoutImage: 1 });
  });

  it("describe solo con atributos públicos y no inventa texto", () => {
    const perfume = build([perfumeRow()]).catalog.products[0] as Perfume;
    expect(perfume.family).toBe("Eau de Parfum · Amaderada");
    expect(perfume.description).toBe("Eau de Parfum de familia amaderada.");
    const bare = build([perfumeRow({ concentration: undefined, olfactiveFamily: "other" })]).catalog
      .products[0] as Perfume;
    expect(bare).toMatchObject({ family: "Perfume", description: "" });
  });
});

describe("WP-S01 · filas sin id: el orden no depende de su posición en el archivo", () => {
  it("da el mismo catálogo con las filas en cualquier orden", () => {
    const rows = [
      perfumeRow({ id: undefined, price3ML: 20000 }),
      perfumeRow({ id: undefined, price3ML: 25000 }),
      sealedRow({ id: undefined }),
      perfumeRow({ id: undefined, name: "Otro", brand: "Creed" }),
    ];
    expect(JSON.stringify(build([...rows].reverse()))).toBe(JSON.stringify(build(rows)));
  });
});
