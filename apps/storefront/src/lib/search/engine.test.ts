import { describe, expect, it } from "vitest";
import { SEARCH_PRODUCTS } from "./fixtures";
import { createEngine } from "./engine";
import { buildSearchIndex, parseSearchIndex } from "./index-data";

const search = createEngine(SEARCH_PRODUCTS);
const slugs = (query: string) => search(query).map((product) => product.slug);

describe("WP-S13 · el buscador tolera tildes y errores de tipeo", () => {
  it.each([
    ["sin tilde", "arabe citrico", "lattafa-khamrah"],
    ["con tilde de más", "Khámrah", "lattafa-khamrah"],
    ["una letra cambiada", "kamrah", "lattafa-khamrah"],
    ["marca mal escrita", "latafa", "lattafa-khamrah"],
    ["a medio escribir", "kha", "lattafa-khamrah"],
    ["número separado", "9 pm", "afnan-9pm"],
    ["por tipo de producto", "reloj casio", "casio-mtp"],
  ])("%s: «%s»", (_case, query, expected) => {
    expect(slugs(query)).toContain(expected);
  });

  it("exige todas las palabras", () => {
    expect(slugs("khamrah casio")).toEqual([]);
  });

  it("no corrige números: «500» no trae productos de 50 o 100", () => {
    expect(slugs("500ml")).toEqual([]);
  });

  it("el nombre pesa más que la familia", () => {
    expect(slugs("amber")[0]).toBe("al-haramain-amber-oud");
  });
});

describe("WP-S13 · el índice del buscador solo lleva lo que la tienda ya muestra (ADR-027)", () => {
  const bestSellers = { decants: ["afnan-9pm"], watches: ["casio-mtp"], perfumes: ["no-existe"] };
  const index = buildSearchIndex(SEARCH_PRODUCTS, bestSellers);

  it("sin descripciones y con la foto más chica", () => {
    const [first] = index.products;
    expect([first?.description, first?.imageAlt, first?.image?.src, first?.image?.srcSet]).toEqual([
      "",
      "",
      "/catalog-img/khamrah-240.webp",
      "",
    ]);
  });

  it("sugiere los más vendidos que siguen publicados", () => {
    expect(index.suggested).toEqual(["afnan-9pm", "casio-mtp"]);
  });

  it("sin ventas registradas sugiere los primeros del catálogo", () => {
    const empty = { decants: [], watches: [], perfumes: [] };
    expect(buildSearchIndex(SEARCH_PRODUCTS, empty).suggested).toHaveLength(4);
  });

  it("lo que llega mal formado se descarta", () => {
    const raw = {
      products: [...index.products, { id: "x", slug: "x", name: "X", brand: "X", kind: "watch" }],
      suggested: ["afnan-9pm", 4],
    };
    const parsed = parseSearchIndex(raw);
    expect([parsed?.products.length, parsed?.suggested]).toEqual([4, ["afnan-9pm"]]);
    expect(parseSearchIndex("<html>")).toBeNull();
  });
});
