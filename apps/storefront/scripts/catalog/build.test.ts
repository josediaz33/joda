import { describe, expect, it } from "vitest";
import type { Perfume, Watch } from "../../src/lib/catalog/types.ts";
import { buildCatalog, pricePerMl, slugify } from "./build.ts";
import { perfumeRow, sealedRow, watchRow, type Row } from "./fixtures.ts";

function build(products: Row[], imageIds: string[] = []) {
  return buildCatalog({ products, imageIds: new Set(imageIds) });
}

describe("WP-S09 · visibilidad: false oculta, true muestra, sin marca decide el tipo", () => {
  const names = (rows: Row[]) => build(rows).catalog.products.map((p) => p.name);
  const auto = { catalogVisible: undefined };

  it("oculta lo marcado en falso aunque tenga stock", () => {
    const { catalog, report } = build([
      perfumeRow({ id: 1, name: "Decant oculto", catalogVisible: false }),
      sealedRow({ id: 2, name: "Sellado oculto", catalogVisible: false }),
      watchRow({ id: 3, catalogVisible: false }),
    ]);
    expect(catalog.products).toEqual([]);
    expect(report.skipped).toMatchObject({ hidden: 3, withoutStock: 0 });
  });

  it("muestra lo marcado en verdadero aunque no tenga stock", () => {
    const empty = { stockSealed: 0, stockOpenML: 0 };
    expect(
      names([
        sealedRow({ id: 1, name: "Sellado", ...empty }),
        sealedRow({ id: 2, name: "Tester", type: "tester", ...empty }),
        watchRow({ id: 3, ...empty }),
      ]),
    ).toHaveLength(3);
  });

  it("sin marca, muestra los decants siempre y sin stock quedan «Consultar»", () => {
    const perfume = build([perfumeRow({ ...auto, stockOpenML: 0 })]).catalog.products[0] as Perfume;
    expect(perfume.variants.map((v) => v.availability)).toEqual(["consult", "consult", "consult"]);
  });

  it("sin marca, muestra sellados, testers y relojes solo con stock", () => {
    const empty = { ...auto, stockSealed: 0 };
    const { catalog, report } = build([
      sealedRow({ id: 1, name: "Sellado sin", ...empty }),
      sealedRow({ id: 2, name: "Tester sin", type: "tester", ...empty }),
      watchRow({ id: 3, name: "Reloj sin", ...empty }),
      sealedRow({ id: 4, name: "Sellado con", ...auto, stockSealed: 1 }),
      sealedRow({ id: 5, name: "Tester con", type: "tester", ...auto, stockSealed: 1 }),
      watchRow({ id: 6, name: "Reloj con", ...auto, stockSealed: 1 }),
    ]);
    expect(catalog.products.map((p) => p.name).sort()).toEqual([
      "Reloj con",
      "Sellado con",
      "Tester con",
    ]);
    expect(report.skipped).toMatchObject({ hidden: 0, withoutStock: 3 });
  });

  it("decide por fila: el decant se publica y el sellado sin stock del mismo perfume no", () => {
    const perfume = build([
      perfumeRow({ id: 1, ...auto }),
      sealedRow({ id: 2, ...auto, stockSealed: 0 }),
    ]).catalog.products[0] as Perfume;
    expect(perfume.variants.map((v) => v.format)).toEqual(["decant", "decant", "decant"]);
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

  it("ofrece solo decants de 3, 5 y 10 ml aunque el v2 guarde otro formato", () => {
    const { catalog } = build([perfumeRow({ price30ML: 200000 })]);
    const perfume = catalog.products[0] as Perfume;
    expect(perfume.variants.map((v) => v.volumeMl)).toEqual([3, 5, 10]);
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

describe("WP-S12 · tamaño escrito como texto en el v2", () => {
  const sealed = (sizeML: unknown, extra: Row = {}) =>
    sealedRow({ id: 2, sizeML, stockSealed: 1, ...extra });
  const variants = (rows: Row[]) => {
    const product = build(rows).catalog.products[0] as Perfume | undefined;
    return product?.variants ?? [];
  };

  it("un entero exacto escrito como texto vale igual que el número", () => {
    expect(variants([sealed("100")])).toEqual(variants([sealed(100)]));
    expect(variants([sealed("100", { type: "tester" })])[0]).toMatchObject({
      volumeMl: 100,
      label: "Tester 100 ml",
      pricePerMlPyg: "12000",
    });
  });

  it.each(["100 ml", "100.5", "100,0", " 100", "100 ", "0100", "1e2", "0x64", "-100", "0", ""])(
    "«%s» no es un tamaño: la fila no se publica como formato",
    (sizeML) => {
      expect(variants([sealed(sizeML)])).toEqual([]);
    },
  );

  it("el frasco con tamaño de texto suma para los decants y se junta con el numérico", () => {
    const list = variants([
      perfumeRow({ id: 1, stockOpenML: 0 }),
      sealed("100"),
      sealed(100, { id: 3 }),
    ]);
    expect(list.map((variant) => [variant.format, variant.volumeMl, variant.availability])).toEqual(
      [
        ["decant", 3, "available"],
        ["decant", 5, "available"],
        ["decant", 10, "available"],
        ["sealed", 100, "available"],
      ],
    );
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

describe("WP-S01 · imagen, texto y orden", () => {
  it("un reloj pide la primera imagen existente del snapshot y lo que tiene foto va primero", () => {
    const { catalog, imageJobs, report } = build(
      [
        watchRow({ id: 1, name: "Sin foto", brand: "A" }),
        watchRow({ id: 2, name: "Con foto", brand: "Z", imageIds: ["no-existe", "img-1"] }),
      ],
      ["img-1"],
    );
    expect(imageJobs.get("z-con-foto")).toEqual({ from: "snapshot", id: "img-1" });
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

describe("WP-S09 · género y tipo salen de la configuración por slug", () => {
  const classification = { "creed-aventus": { gender: "masculino", segment: "nicho" } } as const;
  const classified = (rows: Row[]) =>
    buildCatalog({ products: rows, imageIds: new Set() }, classification);

  it("toma género y tipo de la configuración, no de las categorías del v2", () => {
    const { catalog, report } = classified([perfumeRow({ categoryIds: ["femenino"] })]);
    expect(catalog.products[0]).toMatchObject({ gender: "masculino", segment: "nicho" });
    expect(report.unclassified).toEqual([]);
  });

  it("un perfume sin clasificar se publica igual y queda avisado; un reloj no se clasifica", () => {
    const { catalog, report } = classified([
      perfumeRow({ id: 1, name: "Nuevo" }),
      watchRow({ id: 2 }),
    ]);
    expect(catalog.products).toHaveLength(2);
    expect(catalog.products.find((p) => p.kind === "perfume")).toMatchObject({
      gender: null,
      segment: null,
    });
    expect(report.unclassified).toEqual(["creed-nuevo"]);
  });
});

describe("WP-S09 · informe de decants que no se ofrecen", () => {
  it("cuenta los perfumes con decant y nombra los excluidos con su motivo", () => {
    const { report } = build([
      perfumeRow({ id: 1, name: "Con decant" }),
      perfumeRow({ id: 2, name: "Oculto", catalogVisible: false }),
      perfumeRow({ id: 3, name: "Sin precio", price3ML: 0, price5ML: 0, price10ML: 0 }),
      sealedRow({ id: 4, name: "Solo sellado" }),
    ]);
    expect(report.decantPerfumes).toBe(1);
    expect(report.excludedDecants).toEqual([
      { brand: "Creed", name: "Oculto", reason: "oculto en el v2" },
      { brand: "Creed", name: "Sin precio", reason: "sin precio de 3, 5 ni 10 ml" },
    ]);
  });
});

describe("WP-S10 · la foto de un perfume es su portada, según venda decants o no", () => {
  const kinds: string[] = [];
  const covers = (rows: Row[]) =>
    buildCatalog({ products: rows, imageIds: new Set(["img-1"]) }, undefined, (slug, kind) => {
      kinds.push(`${slug}:${kind}`);
      return slug === "creed-pendiente"
        ? { status: "pending" }
        : { status: "ready", file: `${slug}.webp` };
    });

  it("pide la portada con decants solo si el perfume los vende", () => {
    kinds.length = 0;
    covers([
      perfumeRow({ id: 1, name: "Con decants" }),
      sealedRow({ id: 2, name: "Solo sellado" }),
    ]);
    // Quien se vende en frasco pide además la foto del frasco solo (WP-S19).
    expect(kinds).toEqual([
      "creed-con-decants:decant",
      "creed-solo-sellado:sealed",
      "creed-solo-sellado:bottle",
    ]);
  });

  it("no usa la foto del v2 en un perfume: sin portada aprobada queda placeholder", () => {
    const { catalog, imageJobs, report } = covers([
      perfumeRow({ id: 1, name: "Pendiente", imageIds: ["img-1"] }),
      perfumeRow({ id: 2, name: "Lista", imageIds: ["img-1"] }),
    ]);
    expect([...imageJobs]).toEqual([["creed-lista", { from: "file", path: "creed-lista.webp" }]]);
    expect(catalog.products).toHaveLength(2);
    expect(report).toMatchObject({ pendingCovers: 1, withImage: 1, withoutImage: 1 });
  });
});

describe("WP-S19 · foto del frasco solo para «Perfumes»", () => {
  const rows = [perfumeRow(), sealedRow()];
  const run = (coverFor: Parameters<typeof buildCatalog>[2], products = rows) =>
    buildCatalog({ products, imageIds: new Set<string>() }, {}, coverFor);

  it("pide la portada con decants y, aparte, la del frasco solo", () => {
    const result = run((_, kind) => ({ status: "ready", file: `${kind}.webp` }));
    expect(result.imageJobs.get("creed-aventus")).toEqual({ from: "file", path: "decant.webp" });
    expect(result.bottleJobs.get("creed-aventus")).toEqual({ from: "file", path: "bottle.webp" });
    expect(result.report.withoutBottle).toEqual([]);
  });

  it("sin foto del frasco lo informa y no usa la de decants", () => {
    const result = run((_, kind) =>
      kind === "decant"
        ? { status: "ready", file: "decant.webp" }
        : { status: "none", reason: "sin portada configurada" },
    );
    expect(result.bottleJobs.size).toBe(0);
    expect(result.report.withoutBottle).toEqual([{ brand: "Creed", name: "Aventus" }]);
  });

  it("quien solo vende decants no la pide; un sellado sin decants sí, y sin ella no se avisa", () => {
    const ready = () => ({ status: "ready" as const, file: "a.webp" });
    expect(run(ready, [perfumeRow()]).bottleJobs.size).toBe(0);
    expect(run(ready, [sealedRow()]).bottleJobs.size).toBe(1);
    const none = run(() => ({ status: "none", reason: "sin portada configurada" }), [sealedRow()]);
    expect(none.bottleJobs.size).toBe(0);
    expect(none.report.withoutBottle).toEqual([]);
  });
});

describe("WP-S10 · aviso de perfumes sin portada que les sirva", () => {
  it("los cuenta y nombra con el motivo; una pendiente o una lista no figuran", () => {
    const reason = "la portada configurada es para otro tipo de venta";
    const { report } = buildCatalog(
      {
        products: [
          perfumeRow({ id: 1, name: "Sin portada" }),
          perfumeRow({ id: 2, name: "Lista" }),
          watchRow({ id: 3 }),
        ],
        imageIds: new Set<string>(),
      },
      undefined,
      (slug) =>
        slug === "creed-lista"
          ? { status: "ready", file: "lista.webp" }
          : { status: "none", reason },
    );
    expect(report.withoutCover).toEqual([{ brand: "Creed", name: "Sin portada", reason }]);
  });
});

describe("WP-S10 · corrección de nombre por configuración", () => {
  it("cambia el nombre que se muestra y conserva el slug del v2", () => {
    const { catalog } = buildCatalog(
      { products: [perfumeRow({ id: 1, name: "Red Velvet" })], imageIds: new Set<string>() },
      undefined,
      undefined,
      { "creed-red-velvet": "Over Red" },
    );
    expect(catalog.products[0]).toMatchObject({
      slug: "creed-red-velvet",
      name: "Over Red",
      imageAlt: "Over Red de Creed",
    });
  });
});
