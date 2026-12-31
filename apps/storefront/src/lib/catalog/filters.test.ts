import { describe, expect, it } from "vitest";
import {
  DEFAULT_FILTERS,
  brandFacets,
  catalogFacets,
  clearedFilters,
  defaultVariant,
  familyFacets,
  filterCatalog,
  isNoindexView,
  normalizeText,
  panelFilterCount,
  parseFilters,
  serializeFilters,
  type CatalogFilters,
  type CategoryFilter,
  visibleBrands,
} from "./filters";
import { perfume, sampleCatalog, variant, watch } from "./fixtures";
import type { Product } from "./types";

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
    expect(names({ query: "3ml" })).toEqual(["armaf-club"]);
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
    const entries = filterCatalog(products, { ...DEFAULT_FILTERS, volume: [5] });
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
    expect(names({ brand: ["casio"] }).sort()).toEqual(["casio-aq-230", "casio-mtp"]);
  });

  it("las familias salen de lo que sigue a «·» y se agrupan sin acentos", () => {
    expect(familyFacets(products).map((f) => f.key)).toEqual(["amaderada", "citrica", "gourmand"]);
    expect(names({ family: ["citrica"] })).toEqual(["dior-sauvage"]);
  });

  it("filtrar por familia excluye relojes y perfumes sin familia", () => {
    expect(names({ family: ["gourmand"] })).toEqual(["lattafa-khamrah"]);
  });

  it("el rango de precio deja solo los formatos que caen dentro, extremos incluidos", () => {
    const entries = filterCatalog(products, { ...DEFAULT_FILTERS, price: "hasta-50" });
    expect(entries.map((e) => e.product.id).sort()).toEqual(["armaf-club", "lattafa-khamrah"]);
    expect(entries.flatMap((e) => e.options.map((o) => o.pricePyg)).sort()).toEqual([
      "22000",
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
  const read = (query: string) => parseFilters(new URLSearchParams(query));

  it("ida y vuelta sin perder nada", () => {
    const filters: CatalogFilters = {
      category: "decants",
      query: "oud árabe",
      gender: ["masculino", "unisex"],
      segment: ["disenador", "arabe"],
      family: ["floral", "citrica"],
      brand: ["lattafa", "dior"],
      price: "50-150",
      volume: [3, 10],
      offersOnly: true,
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
    expect(read("volumen=abc").volume).toEqual([]);
  });

  it("la búsqueda se recorta y la familia llega normalizada", () => {
    expect(read(`q=${"a".repeat(200)}`).query).toHaveLength(80);
    expect(read("familia=Cítrica").family).toEqual(["citrica"]);
  });

  it("cuenta solo los filtros del panel", () => {
    expect(panelFilterCount({ ...DEFAULT_FILTERS, category: "perfumes", query: "x" })).toBe(0);
    expect(panelFilterCount({ ...DEFAULT_FILTERS, family: ["floral"], volume: [5] })).toBe(2);
  });
});

describe("WP-S02b · las facetas solo ofrecen opciones con resultados", () => {
  const facets = (filters: Partial<CatalogFilters>) =>
    catalogFacets(products, { ...DEFAULT_FILTERS, ...filters });
  const keys = (options: { key: string }[]) => options.map((option) => option.key);

  it("sin filtros ofrece todo el catálogo", () => {
    expect(keys(facets({}).brands)).toEqual(["armaf", "casio", "dior", "lattafa", "otra"]);
    expect(keys(facets({}).volumes)).toEqual(["3", "5", "10", "100"]);
  });

  it("«Perfumes» no ofrece una marca que solo tiene decants (Armaf), y los conteos son de lo visible", () => {
    const { brands } = facets({ category: "perfumes" });
    expect(keys(brands)).toEqual(["dior", "lattafa", "otra"]);
    expect(brands.every((brand) => brand.count === 1)).toBe(true);
  });

  it("cada marca ofrecida con la categoría activa devuelve al menos un producto", () => {
    for (const category of ["perfumes", "decants", "relojes"] as const) {
      for (const brand of facets({ category }).brands) {
        expect(names({ category, brand: [brand.key] }).length).toBe(brand.count);
        expect(brand.count).toBeGreaterThan(0);
      }
    }
  });

  it("«Decants» deja la familia sin la de un perfume que solo se vende sellado", () => {
    expect(keys(facets({ category: "decants" }).families)).toEqual([
      "amaderada",
      "citrica",
      "gourmand",
    ]);
    expect(keys(facets({ category: "perfumes" }).families)).toEqual(["citrica", "gourmand"]);
  });

  it("«Relojes» no ofrece familias ni tamaños", () => {
    const relojes = facets({ category: "relojes" });
    expect(relojes.families).toEqual([]);
    expect(relojes.volumes).toEqual([]);
    expect(keys(relojes.brands)).toEqual(["casio"]);
  });

  it("las facetas se cruzan: con una familia elegida, las marcas son las de esa familia", () => {
    expect(keys(facets({ family: ["gourmand"] }).brands)).toEqual(["lattafa"]);
    expect(keys(facets({ brand: ["armaf"] }).families)).toEqual(["amaderada"]);
  });

  it("una faceta ignora su propio filtro: con una marca elegida se puede pasar a otra", () => {
    expect(keys(facets({ brand: ["dior"] }).brands)).toContain("lattafa");
  });

  it("los tamaños respetan categoría y precio, y los rangos vacíos desaparecen", () => {
    expect(keys(facets({ category: "perfumes" }).volumes)).toEqual(["100"]);
    expect(keys(facets({ category: "decants", price: "hasta-50" }).volumes)).toEqual(["3", "5"]);
    expect(keys(facets({ category: "relojes" }).priceRanges)).toEqual(["150-300", "300-500"]);
  });

  it("la búsqueda también acota las opciones", () => {
    expect(keys(facets({ query: "citrica" }).brands)).toEqual(["dior"]);
  });

  it("conserva la opción elegida aunque dé cero resultados, para poder quitarla", () => {
    const { brands, families, volumes, priceRanges } = facets({
      category: "perfumes",
      brand: ["armaf"],
      family: ["amaderada"],
      volume: [3],
      price: "hasta-50",
    });
    expect(brands).toContainEqual({ key: "armaf", label: "Armaf", count: 0 });
    expect(families).toContainEqual({ key: "amaderada", label: "Amaderada", count: 0 });
    expect(volumes).toContainEqual({ key: "3", label: "3 ml", count: 0 });
    expect(keys(priceRanges)).toContain("hasta-50");
  });

  it("con favoritos, solo ofrece las marcas de los favoritos", () => {
    const favorites = ["armaf-club"];
    const { brands } = catalogFacets(
      products,
      { ...DEFAULT_FILTERS, category: "favoritos" },
      favorites,
    );
    expect(keys(brands)).toEqual(["armaf"]);
  });
});

describe("WP-S09 · filtros de género y tipo", () => {
  const facets = (filters: Partial<CatalogFilters>) =>
    catalogFacets(products, { ...DEFAULT_FILTERS, ...filters });

  it("el género es exacto y deja fuera relojes y perfumes sin clasificar", () => {
    expect(names({ gender: ["masculino"] }).sort()).toEqual(["armaf-club", "dior-sauvage"]);
    expect(names({ gender: ["unisex"] })).toEqual(["lattafa-khamrah"]);
    expect(names({ gender: ["femenino"] })).toEqual([]);
  });

  it("el tipo se cruza con el género", () => {
    expect(names({ segment: ["arabe"] }).sort()).toEqual(["armaf-club", "lattafa-khamrah"]);
    expect(names({ segment: ["arabe"], gender: ["masculino"] })).toEqual(["armaf-club"]);
  });

  it("viajan en la URL como «genero» y «tipo», y un valor desconocido se ignora", () => {
    const read = (query: string) => parseFilters(new URLSearchParams(query));
    expect(read("genero=femenino&tipo=disenador")).toMatchObject({
      gender: ["femenino"],
      segment: ["disenador"],
    });
    expect(read("genero=ninos&tipo=toString")).toEqual(DEFAULT_FILTERS);
    expect(panelFilterCount({ ...DEFAULT_FILTERS, gender: ["unisex"], segment: ["nicho"] })).toBe(
      2,
    );
  });

  it("ofrece solo las opciones con resultados, con su nombre y su conteo", () => {
    expect(facets({}).genders).toEqual([
      { key: "masculino", label: "Masculino", count: 2 },
      { key: "unisex", label: "Unisex", count: 1 },
    ]);
    expect(facets({ gender: ["unisex"] }).segments).toEqual([
      { key: "arabe", label: "Árabe", count: 1 },
    ]);
    expect(facets({ category: "relojes" }).genders).toEqual([]);
  });

  it("conserva la opción elegida aunque dé cero, para poder quitarla", () => {
    expect(facets({ segment: ["nicho"] }).segments).toContainEqual({
      key: "nicho",
      label: "Nicho",
      count: 0,
    });
  });
});

describe("WP-S19 · «Perfumes» muestra el frasco, nunca la portada con decants", () => {
  const bottle = { src: "/f-480.webp", srcSet: "/f-480.webp 480w", width: 480, height: 480 };
  const both = (slug: string, overrides = {}) =>
    perfume(slug, {
      variants: [variant(slug, "decant", 5, 40000), variant(slug, "sealed", 100, 280000)],
      ...overrides,
    });
  const imageIn = (category: CategoryFilter, product: Product) =>
    filterCatalog([product], { ...DEFAULT_FILTERS, category })[0]?.product.image;

  it("con foto del frasco solo, la usa en «Perfumes»", () => {
    expect(imageIn("perfumes", both("a", { bottleImage: bottle }))).toEqual(bottle);
  });

  it("sin ella queda sin foto, no la de decants", () => {
    expect(imageIn("perfumes", both("a"))).toBeNull();
  });

  it("fuera de «Perfumes» sigue la portada", () => {
    const product = both("a", { bottleImage: bottle });
    expect(imageIn("todos", product)).toEqual(product.image);
    expect(imageIn("decants", product)).toEqual(product.image);
  });

  it("un sellado o tester usa la del frasco solo si la tiene, y si no conserva la suya", () => {
    const sealed = perfume("b", { variants: [variant("b", "tester", 100, 280000)] });
    expect(imageIn("perfumes", { ...sealed, bottleImage: bottle })).toEqual(bottle);
    expect(imageIn("perfumes", sealed)).toEqual(sealed.image);
    expect(imageIn("todos", { ...sealed, bottleImage: bottle })).toEqual(sealed.image);
  });
});

describe("WP-S20 · la cantidad de cada opción es la que se ve al aplicarla", () => {
  const shown = (
    options: { key: string }[],
    filters: Partial<CatalogFilters>,
    apply: (key: string) => Partial<CatalogFilters>,
  ) => options.map((option) => names({ ...filters, ...apply(option.key) }).length);
  const counts = (options: { count: number }[]) => options.map((option) => option.count);

  it.each<[string, Partial<CatalogFilters>]>([
    ["todo", {}],
    ["decants", { category: "decants" }],
    ["perfumes", { category: "perfumes" }],
    ["decants hasta 50.000", { category: "decants", price: "hasta-50" }],
    ["árabes de 5 ml", { segment: ["arabe"], volume: [5] }],
  ])("en %s: género, tipo, tamaño, precio, familia y marca", (_name, base) => {
    const f = catalogFacets(products, { ...DEFAULT_FILTERS, ...base });
    expect(shown(f.genders, base, (key) => ({ gender: [key as "unisex"] }))).toEqual(
      counts(f.genders),
    );
    expect(shown(f.segments, base, (key) => ({ segment: [key as "arabe"] }))).toEqual(
      counts(f.segments),
    );
    expect(shown(f.volumes, base, (key) => ({ volume: [Number(key)] }))).toEqual(counts(f.volumes));
    expect(shown(f.priceRanges, base, (key) => ({ price: key }))).toEqual(counts(f.priceRanges));
    expect(shown(f.families, base, (key) => ({ family: [key] }))).toEqual(counts(f.families));
    expect(shown(f.brands, base, (key) => ({ brand: [key] }))).toEqual(counts(f.brands));
  });
});

describe("WP-S20 · marcas: las 8 con más productos, «Ver más» y buscador", () => {
  const brand = (key: string, count: number) => ({ key, label: key, count });
  const brands = [
    brand("a", 1),
    brand("b", 9),
    brand("c", 8),
    brand("d", 7),
    brand("e", 6),
    brand("f", 5),
    brand("g", 4),
    brand("h", 3),
    brand("i", 2),
    brand("lattafa", 1),
  ];
  const show = (state: Partial<{ query: string; expanded: boolean; selected: string[] }>) =>
    visibleBrands(brands, { query: "", expanded: false, selected: [], ...state }).map((b) => b.key);

  it("sin más, muestra las 8 con más productos", () => {
    expect(show({})).toEqual(["b", "c", "d", "e", "f", "g", "h", "i"]);
  });

  it("las elegidas se mantienen a la vista aunque no estén entre las 8", () => {
    expect(show({ selected: ["lattafa", "b"] })).toEqual([
      "b",
      "c",
      "d",
      "e",
      "f",
      "g",
      "h",
      "i",
      "lattafa",
    ]);
  });

  it("«Ver más» las muestra todas y el buscador no distingue mayúsculas", () => {
    expect(show({ expanded: true })).toHaveLength(10);
    expect(show({ query: "LAT" })).toEqual(["lattafa"]);
    expect(show({ query: "zzz" })).toEqual([]);
  });
});

describe("WP-S29 · selección múltiple: dentro del grupo suma, entre grupos cruza", () => {
  const read = (query: string) => parseFilters(new URLSearchParams(query));

  it("género, tipo, tamaño, marca y familia suman sus valores", () => {
    expect(names({ gender: ["masculino", "unisex"] }).sort()).toEqual([
      "armaf-club",
      "dior-sauvage",
      "lattafa-khamrah",
    ]);
    expect(names({ segment: ["disenador", "arabe"] })).toHaveLength(3);
    expect(names({ brand: ["dior", "casio"] }).sort()).toEqual([
      "casio-aq-230",
      "casio-mtp",
      "dior-sauvage",
    ]);
    expect(names({ family: ["citrica", "gourmand"] }).sort()).toEqual([
      "dior-sauvage",
      "lattafa-khamrah",
    ]);
    expect(names({ volume: [3, 100] }).sort()).toEqual([
      "armaf-club",
      "dior-sauvage",
      "lattafa-khamrah",
      "sin-familia",
    ]);
  });

  it("entre grupos hay que cumplir todos", () => {
    expect(names({ gender: ["masculino", "unisex"], brand: ["lattafa", "casio"] })).toEqual([
      "lattafa-khamrah",
    ]);
    expect(names({ segment: ["arabe", "disenador"], family: ["citrica"] })).toEqual([
      "dior-sauvage",
    ]);
  });

  it("varios tamaños dejan los formatos de cualquiera de ellos", () => {
    const [club] = filterCatalog(products, {
      ...DEFAULT_FILTERS,
      brand: ["armaf"],
      volume: [3, 5],
    });
    expect(club?.options.map((option) => option.volumeMl)).toEqual([3, 5]);
  });

  it("la URL repite el parámetro, sin duplicados ni valores desconocidos", () => {
    const filters = read(
      "genero=unisex&genero=masculino&genero=unisex&genero=ninos&marca=Dior&marca=DIOR&marca=&volumen=10&volumen=3&volumen=x",
    );
    expect(filters.gender).toEqual(["masculino", "unisex"]);
    expect(filters.brand).toEqual(["dior"]);
    expect(filters.volume).toEqual([3, 10]);
    expect(serializeFilters(filters)).toBe(
      "genero=masculino&genero=unisex&marca=dior&volumen=3&volumen=10",
    );
  });

  it("el precio admite un solo valor", () => {
    expect(read("precio=hasta-50&precio=mas-500").price).toBe("hasta-50");
  });

  it("la cantidad de una opción no cambia por lo elegido en su mismo grupo", () => {
    const facets = (filters: Partial<CatalogFilters>) =>
      catalogFacets(products, { ...DEFAULT_FILTERS, ...filters });
    expect(facets({ gender: ["masculino"] }).genders).toEqual(facets({}).genders);
    expect(facets({ brand: ["dior", "armaf"] }).brands).toEqual(facets({}).brands);
    expect(facets({ volume: [3, 5] }).volumes).toEqual(facets({}).volumes);
  });

  it("conserva todas las elegidas que quedaron en cero", () => {
    const { brands } = catalogFacets(products, {
      ...DEFAULT_FILTERS,
      category: "relojes",
      brand: ["dior", "armaf", "casio"],
    });
    expect(brands.map((brand) => [brand.key, brand.count])).toEqual([
      ["armaf", 0],
      ["casio", 2],
      ["dior", 0],
    ]);
  });

  it("«Limpiar» quita búsqueda y filtros, y deja categoría y orden", () => {
    const filters = read(
      "categoria=decants&orden=menor&q=x&genero=unisex&precio=mas-500&ofertas=1",
    );
    expect(serializeFilters(clearedFilters(filters))).toBe("categoria=decants&orden=menor");
  });
});

describe("WP-S29 · las URL anteriores significan lo mismo", () => {
  const read = (query: string) => parseFilters(new URLSearchParams(query));

  it.each([
    "categoria=perfumes",
    "categoria=decants",
    "categoria=relojes",
    "categoria=favoritos",
    "categoria=decants&volumen=3",
    "categoria=decants&volumen=5",
    "categoria=decants&volumen=10",
    "genero=masculino",
    "genero=femenino",
    "tipo=nicho",
    "tipo=disenador",
    "tipo=arabe",
    "q=casio",
    "familia=citrica",
    "marca=jean+paul+gaultier",
    "precio=150-300",
    "orden=menor",
  ])("%s se lee y se vuelve a escribir igual", (query) => {
    expect(serializeFilters(read(query))).toBe(query);
  });
});

describe("WP-S29 · «Solo ofertas»", () => {
  const offer = { beforePyg: "90000", catalogPyg: "90000" };
  const onSale: Product[] = [
    perfume("con-oferta", {
      variants: [
        { ...variant("con-oferta", "decant", 5, 40000), offer },
        variant("con-oferta", "sealed", 100, 280000),
      ],
    }),
    perfume("sin-oferta", { variants: [variant("sin-oferta", "decant", 5, 30000)] }),
    watch("reloj-oferta", { offer }),
    watch("reloj"),
  ];
  const filters = { ...DEFAULT_FILTERS, offersOnly: true };

  it("deja solo lo que tiene precio de oferta, y solo esos formatos", () => {
    const entries = filterCatalog(onSale, filters);
    expect(entries.map((entry) => entry.product.id)).toEqual(["con-oferta", "reloj-oferta"]);
    expect(entries[0]?.options.map((option) => option.volumeMl)).toEqual([5]);
  });

  it("cuenta los productos en oferta con los demás filtros, y cero fuera de campaña", () => {
    expect(catalogFacets(onSale, DEFAULT_FILTERS).offers).toBe(2);
    expect(catalogFacets(onSale, { ...DEFAULT_FILTERS, category: "relojes" }).offers).toBe(1);
    expect(catalogFacets(products, DEFAULT_FILTERS).offers).toBe(0);
  });

  it("viaja en la URL como «ofertas=1»", () => {
    expect(serializeFilters(filters)).toBe("ofertas=1");
    expect(parseFilters(new URLSearchParams("ofertas=si")).offersOnly).toBe(false);
  });
});

describe("WP-S29 · las vistas combinadas no se indexan (frontend-spec §6.3)", () => {
  const noindex = (query: string) => isNoindexView(parseFilters(new URLSearchParams(query)));

  it.each(["", "categoria=perfumes", "genero=masculino", "marca=dior", "orden=menor"])(
    "«%s» se indexa (con canónica a /catalogo)",
    (query) => {
      expect(noindex(query)).toBe(false);
    },
  );

  it.each([
    "genero=masculino&tipo=arabe",
    "genero=masculino&genero=femenino",
    "categoria=decants&genero=masculino",
    "precio=hasta-50",
    "volumen=5",
    "ofertas=1",
  ])("«%s» no", (query) => {
    expect(noindex(query)).toBe(true);
  });
});
