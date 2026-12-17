import { describe, expect, it } from "vitest";
import { buildCatalog } from "./build.ts";
import { ALLOWED_KEYS, FORBIDDEN_KEYS, collectKeys } from "./privacy-rules.ts";
import { CANARY, CATEGORIES, perfumeRow, sealedRow, watchRow } from "./fixtures.ts";

const rows = [
  perfumeRow({
    id: CANARY.v2Id,
    stockSealed: CANARY.stockSealed,
    stockOpenML: CANARY.stockOpenML,
    imageIds: ["img-1"],
    // Un campo que el v2 agregue mañana tampoco puede salir.
    campoFuturoDelV2: "CANARIO-CAMPO-NUEVO",
    customerName: "CANARIO-CLIENTE",
  }),
  sealedRow({ id: CANARY.v2Id + 1, stockSealed: CANARY.stockSealed }),
  watchRow({ id: CANARY.v2Id + 2, stockSealed: CANARY.stockSealed }),
];
const { catalog } = buildCatalog({
  products: rows,
  categories: CATEGORIES,
  imageIds: new Set(["img-1"]),
});
const json = JSON.stringify(catalog);

describe("WP-S01 · privacidad: lo interno del v2 no sale en el catálogo público", () => {
  it("la salida no está vacía (el test tiene qué verificar)", () => {
    expect(catalog.products).toHaveLength(2);
  });

  it.each(FORBIDDEN_KEYS)("no aparece la clave prohibida %s", (key) => {
    expect(collectKeys(catalog).has(key)).toBe(false);
  });

  it("todas las claves de la salida están en la lista blanca", () => {
    const extra = [...collectKeys(catalog)].filter((key) => !ALLOWED_KEYS.has(key));
    expect(extra).toEqual([]);
  });

  it.each(Object.entries(CANARY))("el valor interno %s no se filtra", (_name, value) => {
    expect(json).not.toContain(String(value));
  });

  it("no filtra notas internas, campos nuevos del v2 ni datos de clientes", () => {
    expect(json).not.toContain("CANARIO");
    expect(json).not.toContain("NOTA-INTERNA");
  });

  it("el id público es el slug: el id numérico del v2 no se expone", () => {
    for (const product of catalog.products) {
      expect(product.id).toBe(product.slug);
      expect(product.id).not.toMatch(/^\d+$/);
    }
  });

  it("la disponibilidad es un estado, nunca una cantidad", () => {
    const states = new Set(["available", "low", "consult"]);
    for (const product of catalog.products) {
      const list = product.kind === "perfume" ? product.variants : [product];
      for (const item of list) expect(states.has(item.availability)).toBe(true);
    }
  });
});
