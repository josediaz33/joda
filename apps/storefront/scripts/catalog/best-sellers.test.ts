import { describe, expect, it } from "vitest";
import { BEST_SELLERS_LIMIT, buildCatalog } from "./build.ts";
import { ALLOWED_KEYS, FORBIDDEN_KEYS, collectKeys } from "./privacy-rules.ts";
import { extractSnapshot } from "./snapshot.ts";
import { perfumeRow, sealedRow, watchRow } from "./fixtures.ts";

// Cantidades «canario»: si una aparece en la salida, se filtró lo vendido.
const UNITS = { khamrahDecant: 7311, khamrahSealed: 7313, yara: 7329, watch: 7337 } as const;

const rows = [
  perfumeRow({ id: 10, brand: "Lattafa", name: "Khamrah" }),
  sealedRow({ id: 11, brand: "Lattafa", name: "Khamrah" }),
  perfumeRow({ id: 20, brand: "Lattafa", name: "Yara" }),
  perfumeRow({ id: 30, brand: "Lattafa", name: "Sin Ventas" }),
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
    // Sellado y decant del mismo perfume suman en «Perfumes».
    line(1, 11, "sealed", UNITS.khamrahSealed),
    line(2, 20, "decant", UNITS.yara),
    line(2, 40, "sealed", UNITS.watch),
    // Insumos y líneas sin su venta (huérfanas) no cuentan.
    line(1, 30, "supply", 9000),
    line(99, 30, "decant", 9000),
  ],
};
const { catalog } = buildCatalog(tables);
const json = JSON.stringify(catalog);

describe("WP-S11 · «Los más vendidos»: solo sale el orden", () => {
  it("ordena por unidades y agrupa las filas del v2 como el catálogo", () => {
    expect(catalog.bestSellers.perfumes).toEqual(["lattafa-khamrah", "lattafa-yara"]);
    expect(catalog.bestSellers.watches).toEqual(["casio-w-218h"]);
  });

  it("«Decants» cuenta solo unidades de decant", () => {
    // Khamrah: 7311 decants; Yara: 7329.
    expect(catalog.bestSellers.decants).toEqual(["lattafa-yara", "lattafa-khamrah"]);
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
      perfumeRow({ id: 100 + i, name: `Perfume ${i}` }),
    );
    const result = buildCatalog({
      products: many,
      imageIds: new Set<string>(),
      sales: [{ id: 1 }],
      saleItems: many.map((row, i) => line(1, row.id as number, "decant", i + 1)),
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
