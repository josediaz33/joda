import { describe, expect, it } from "vitest";
import { BEST_SELLERS_LIMIT, buildCatalog } from "./build.ts";
import { ALLOWED_KEYS, FORBIDDEN_KEYS, collectKeys } from "./privacy-rules.ts";
import { extractSnapshot } from "./snapshot.ts";
import { perfumeRow, sealedRow, watchRow } from "./fixtures.ts";

// Cantidades «canario»: si una aparece en la salida, se filtró lo vendido.
const UNITS = {
  khamrahDecant: 7349,
  khamrahSealed: 7313,
  yaraDecant: 7311,
  yaraTester: 7321,
  soloDecant: 7351,
  watch: 7337,
} as const;

const rows = [
  perfumeRow({ id: 10, brand: "Lattafa", name: "Khamrah" }),
  sealedRow({ id: 11, brand: "Lattafa", name: "Khamrah" }),
  perfumeRow({ id: 20, brand: "Lattafa", name: "Yara" }),
  sealedRow({ id: 21, brand: "Lattafa", name: "Yara" }),
  perfumeRow({ id: 30, brand: "Lattafa", name: "Sin Ventas" }),
  // Se vende en frasco, pero solo salió en decant: no va en «Perfumes».
  perfumeRow({ id: 50, brand: "Lattafa", name: "Solo Decant" }),
  sealedRow({ id: 51, brand: "Lattafa", name: "Solo Decant" }),
  watchRow({ id: 40 }),
];
const line = (saleId: number, productId: number, type: string, quantity: number) => ({
  saleId,
  productId,
  type,
  quantity,
  unitPrice: 999999,
  unitCost: 888888,
});
const tables = {
  products: rows,
  imageIds: new Set<string>(),
  sales: [{ id: 1 }, { id: 2 }],
  saleItems: [
    line(1, 10, "decant", UNITS.khamrahDecant),
    line(1, 11, "sealed", UNITS.khamrahSealed),
    line(2, 20, "decant", UNITS.yaraDecant),
    line(2, 21, "tester", UNITS.yaraTester),
    line(2, 50, "decant", UNITS.soloDecant),
    line(2, 40, "sealed", UNITS.watch),
    // Insumos y líneas sin su venta (huérfanas) no cuentan.
    line(1, 30, "supply", 9000),
    line(99, 30, "decant", 9000),
  ],
};
const { catalog } = buildCatalog(tables);
const json = JSON.stringify(catalog);

describe("WP-S11 · «Los más vendidos»: solo sale el orden", () => {
  it("«Perfumes» cuenta solo sellados y testers, no decants (WP-S19)", () => {
    // Frascos: Yara 7321, Khamrah 7313; contando decants, Khamrah iría primero.
    expect(catalog.bestSellers.perfumes).toEqual(["lattafa-yara", "lattafa-khamrah"]);
    expect(catalog.bestSellers.watches).toEqual(["casio-w-218h"]);
  });

  it("«Decants» cuenta solo unidades de decant", () => {
    expect(catalog.bestSellers.decants).toEqual([
      "lattafa-solo-decant",
      "lattafa-khamrah",
      "lattafa-yara",
    ]);
  });

  it("los puestos son slugs de texto: ni cantidades ni clientes", () => {
    for (const list of Object.values(catalog.bestSellers)) {
      expect(list.every((entry) => typeof entry === "string")).toBe(true);
    }
    for (const value of [...Object.values(UNITS), 999999, 888888]) {
      expect(json).not.toContain(String(value));
    }
    const keys = collectKeys(catalog);
    expect([...keys].filter((key) => !ALLOWED_KEYS.has(key))).toEqual([]);
    expect(FORBIDDEN_KEYS.filter((key) => keys.has(key))).toEqual([]);
  });

  it("publica como máximo los primeros puestos", () => {
    const many = Array.from({ length: 12 }, (_, i) =>
      sealedRow({ id: 100 + i, name: `Perfume ${i}` }),
    );
    const result = buildCatalog({
      products: many,
      imageIds: new Set<string>(),
      sales: [{ id: 1 }],
      saleItems: many.map((row, i) => line(1, row.id as number, "sealed", i + 1)),
    });
    expect(result.catalog.bestSellers.perfumes).toHaveLength(BEST_SELLERS_LIMIT);
  });

  it("del snapshot solo se leen los campos que ordenan: nada de clientes ni importes", () => {
    const loaded = extractSnapshot({
      tables: {
        products: [],
        sales: [{ id: 1, customerName: "CANARIO-CLIENTE", totalAmount: 5 }],
        saleItems: [line(1, 10, "decant", 2)],
        customers: [{ name: "CANARIO-CLIENTE" }],
      },
    });
    expect(loaded.sales).toEqual([{ id: 1 }]);
    expect(loaded.saleItems).toEqual([{ saleId: 1, productId: 10, type: "decant", quantity: 2 }]);
  });
});
