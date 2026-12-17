import { describe, expect, it } from "vitest";
import {
  DEFAULT_FILTERS,
  brandFacets,
  defaultVariant,
  familyFacets,
  filterCatalog,
  normalizeText,
  panelFilterCount,
  parseFilters,
  serializeFilters,
  type CatalogFilters,
} from "./filters";
import { sampleCatalog, watch } from "./fixtures";

const products = sampleCatalog();
const names = (filters: Partial<CatalogFilters>, favorites: string[] = []) =>
  filterCatalog(products, { ...DEFAULT_FILTERS, ...filters }, favorites).map(
    (entry) => entry.product.id,
  );

describe("WP-S02 · búsqueda sin acentos (ADR-027)", () => {
  it("normaliza mayúsculas, acentos y espacios", () => {
    expect(normalizeText("  CÍTRICA   Ámbar ")).toBe("citrica ambar");
  });

  it("encuentra «Cítrica» escribiendo sin acento y «citrica» con mayúsculas", () => {
    expect(names({ query: "citrica" })).toEqual(["dior-sauvage"]);
    expect(names({ query: "CÍTRICA" })).toEqual(["dior-sauvage"]);
  });

  it("busca en nombre y marca, y todos los términos tienen que aparecer", () => {
    expect(names({ query: "lattafa khamrah" })).toEqual(["lattafa-khamrah"]);
    expect(names({ query: "lattafa sauvage" })).toEqual([]);
  });

  it("entiende palabras del dominio: «decants» no trae relojes ni sellados solos, «relojes» sí relojes", () => {
    expect(names({ query: "decants" })).not.toContain("casio-aq-230");
    expect(names({ query: "decants" })).not.toContain("sin-familia");
    expect(names({ query: "relojes" }).sort()).toEqual(["casio-aq-230", "casio-mtp"]);
  });

  it("encuentra por tamaño del formato", () => {
    expect(names({ query: "30ml" })).toEqual(["armaf-club"]);
  });
});

describe("WP-S02 · categorías y formatos visibles", () => {
  it("«Decants» muestra solo formatos decant y deja fuera lo que no los tiene", () => {
    const entries = filterCatalog(products, { ...DEFAULT_FILTERS, category: "decants" });
    expect(entries.map((e) => e.product.id)).not.toContain("sin-familia");
    for (const entry of entries) {
      expect(entry.options.every((option) => option.format === "decant")).toBe(true);
    }
  });

  it("«Perfumes» muestra solo el frasco completo (sellado y tester)", () => {
    const entries = filterCatalog(products, { ...DEFAULT_FILTERS, category: "perfumes" });
    expect(entries.map((e) => e.product.id).sort()).toEqual([
      "dior-sauvage",
      "lattafa-khamrah",
      "sin-familia",
    ]);
    for (const entry of entries) {
      expect(entry.options.every((option) => option.format !== "decant")).toBe(true);
    }
  });

  it("«Relojes» solo trae relojes y «Todo» trae todo", () => {
    expect(names({ category: "relojes" }).sort()).toEqual(["casio-aq-230", "casio-mtp"]);
    expect(names({}).length).toBe(products.length);
  });

  it("«Favoritos» trae solo los guardados", () => {
    expect(names({ category: "favoritos" }, ["casio-mtp"])).toEqual(["casio-mtp"]);
    expect(names({ category: "favoritos" })).toEqual([]);
  });

  it("el tamaño deja un solo formato por producto y excluye relojes", () => {
    const entries = filterCatalog(products, { ...DEFAULT_FILTERS, volume: 5 });
    expect(entries.map((e) => e.product.id).sort()).toEqual([
      "armaf-club",
      "dior-sauvage",
      "lattafa-khamrah",
    ]);
    expect(entries.every((entry) => entry.options.length === 1)).toBe(true);
  });
});

describe("WP-S02 · marca, familia olfativa y rango de precio", () => {
  it("«Casio» y «CASIO» son la misma marca", () => {
    expect(brandFacets(products).find((b) => b.key === "casio")).toEqual({
      key: "casio",
      label: "Casio",
      count: 2,
    });
    expect(names({ brand: "casio" }).sort()).toEqual(["casio-aq-230", "casio-mtp"]);
  });

  it("las familias salen de lo que sigue a «·» y se agrupan sin acentos", () => {
    expect(familyFacets(products).map((f) => f.key)).toEqual(["amaderada", "citrica", "gourmand"]);
    expect(names({ family: "citrica" })).toEqual(["dior-sauvage"]);
  });

  it("filtrar por familia excluye relojes y perfumes sin familia", () => {
    expect(names({ family: "gourmand" })).toEqual(["lattafa-khamrah"]);
  });

  it("el rango de precio deja solo los formatos que caen dentro, extremos incluidos", () => {
    const entries = filterCatalog(products, { ...DEFAULT_FILTERS, price: "hasta-50" });
    expect(entries.map((e) => e.product.id).sort()).toEqual(["armaf-club", "lattafa-khamrah"]);
    expect(entries.flatMap((e) => e.options.map((o) => o.pricePyg)).sort()).toEqual([
      "35000",
      "40000",
    ]);
  });

  it("«Más de 500.000» trae el sellado caro y ningún reloj de menos", () => {
    expect(names({ price: "mas-500" })).toEqual(["dior-sauvage"]);
  });

  it("el rango aplica también al precio del reloj", () => {
    expect(names({ price: "300-500", category: "relojes" })).toEqual(["casio-aq-230"]);
  });
});

describe("WP-S02 · orden y formato preseleccionado", () => {
  it("el formato por defecto es el más barato que no sea «Consultar disponibilidad»", () => {
    const sauvage = filterCatalog(products, DEFAULT_FILTERS).find(
      (e) => e.product.id === "dior-sauvage",
    );
    expect(sauvage?.initial?.volumeMl).toBe(10);
    expect(defaultVariant([])).toBeUndefined();
  });

  it("si todos los formatos son «Consultar», se preselecciona el más barato", () => {
    const sauvage = sampleCatalog().find((p) => p.id === "dior-sauvage");
    if (sauvage?.kind !== "perfume") throw new Error("fixture");
    const consult = sauvage.variants.map((v) => ({ ...v, availability: "consult" as const }));
    expect(defaultVariant(consult)?.id).toBe(sauvage.variants[0].id);
  });

  it("«Menor precio» y «Mayor precio» ordenan por el importe, como enteros", () => {
    const menor = filterCatalog(products, { ...DEFAULT_FILTERS, sort: "menor" }).map((e) =>
      Number(e.pricePyg),
    );
    expect(menor).toEqual([...menor].sort((a, b) => a - b));
    const mayor = filterCatalog(products, { ...DEFAULT_FILTERS, sort: "mayor" }).map((e) =>
      Number(e.pricePyg),
    );
    expect(mayor).toEqual([...mayor].sort((a, b) => b - a));
  });

  it("compara importes grandes sin perder precisión", () => {
    const a = watch("a", { pricePyg: "9007199254740993" });
    const b = watch("b", { pricePyg: "9007199254740992" });
    const sorted = filterCatalog([a, b], { ...DEFAULT_FILTERS, sort: "menor" });
    expect(sorted.map((e) => e.product.id)).toEqual(["b", "a"]);
  });

  it("«Nuestra selección» pone primero lo que tiene foto y los perfumes antes que los relojes", () => {
    const order = names({});
    expect(order[order.length - 1]).toBe("lattafa-khamrah");
    expect(order.indexOf("armaf-club")).toBeLessThan(order.indexOf("casio-aq-230"));
  });
});

describe("WP-S02 · los filtros viven en la URL", () => {
  const read = (query: string) => {
    const params = new URLSearchParams(query);
    return parseFilters((key) => params.get(key));
  };

  it("ida y vuelta sin perder nada", () => {
    const filters: CatalogFilters = {
      category: "decants",
      query: "oud árabe",
      family: "floral",
      brand: "lattafa",
      price: "50-150",
      volume: 10,
      sort: "menor",
    };
    expect(read(serializeFilters(filters))).toEqual(filters);
  });

  it("sin filtros la URL queda vacía", () => {
    expect(serializeFilters(DEFAULT_FILTERS)).toBe("");
    expect(read("")).toEqual(DEFAULT_FILTERS);
  });

  it("un valor inválido cae al valor por defecto", () => {
    expect(read("categoria=zapatos&orden=azar&precio=gratis&volumen=-3")).toEqual(DEFAULT_FILTERS);
    expect(read("volumen=abc").volume).toBeNull();
  });

  it("la búsqueda se recorta y la familia llega normalizada", () => {
    expect(read(`q=${"a".repeat(200)}`).query).toHaveLength(80);
    expect(read("familia=Cítrica").family).toBe("citrica");
  });

  it("cuenta solo los filtros del panel", () => {
    expect(panelFilterCount({ ...DEFAULT_FILTERS, category: "perfumes", query: "x" })).toBe(0);
    expect(panelFilterCount({ ...DEFAULT_FILTERS, family: "floral", volume: 5 })).toBe(2);
  });
});
