import { describe, expect, it } from "vitest";
import { InvalidDecantInputError } from "../shared/errors.js";
import { Percentage } from "../shared/percentage.js";
import { Quantity } from "../shared/quantity.js";
import {
  availabilityState,
  decantAvailability,
  decantAvailabilityBreakdown,
  largestBulkAvailable,
  type DecantAvailabilityBomComponent,
} from "./availability.js";

/** Constructor con valores por defecto razonables; sobrescribir solo lo relevante de cada test. */
function bomComponent(
  overrides: Partial<DecantAvailabilityBomComponent> = {},
): DecantAvailabilityBomComponent {
  return {
    available: Quantity.units(100),
    perUnit: Quantity.units(1),
    ...overrides,
  };
}

describe("RN-FRA-06 · disponibilidad de una variante bajo pedido", () => {
  it("granel 114,65 ml, decant de 10 ml al 2%, 99 viales/atomizadores y 199 etiquetas da 11", () => {
    const result = decantAvailability({
      bulkAvailable: Quantity.ml(114.65),
      mlPerUnit: 10,
      wasteFactor: Percentage.of(0.02),
      bom: [
        bomComponent({ available: Quantity.units(99) }),
        bomComponent({ available: Quantity.units(99) }),
        bomComponent({ available: Quantity.units(199) }),
      ],
    });

    expect(result).toBe(11);
  });

  it("sin insumos que limiten (BOM vacío), la disponibilidad es solo la del líquido", () => {
    const result = decantAvailability({
      bulkAvailable: Quantity.ml(114.65),
      mlPerUnit: 10,
      wasteFactor: Percentage.of(0.02),
      bom: [],
    });

    expect(result).toBe(11);
  });

  it("cuando un insumo escasea más que el líquido, ese insumo es el que manda", () => {
    const result = decantAvailability({
      bulkAvailable: Quantity.ml(1_000),
      mlPerUnit: 10,
      wasteFactor: Percentage.of(0.02),
      bom: [bomComponent({ available: Quantity.units(3) })],
    });

    expect(result).toBe(3);
  });

  it("un decant que consume más de una unidad por componente divide la disponibilidad del insumo", () => {
    const result = decantAvailability({
      bulkAvailable: Quantity.ml(1_000),
      mlPerUnit: 10,
      wasteFactor: Percentage.of(0.02),
      bom: [bomComponent({ available: Quantity.units(10), perUnit: Quantity.units(4) })],
    });

    expect(result).toBe(2);
  });
});

describe("RN-FRA-06 · argumentos fuera de rango son un bug del llamador", () => {
  it("mlPerUnit no positivo lanza InvalidDecantInputError", () => {
    expect(() =>
      decantAvailability({
        bulkAvailable: Quantity.ml(100),
        mlPerUnit: 0,
        wasteFactor: Percentage.of(0.02),
        bom: [],
      }),
    ).toThrow(InvalidDecantInputError);
  });

  it("mlPerUnit no finito lanza InvalidDecantInputError", () => {
    expect(() =>
      decantAvailability({
        bulkAvailable: Quantity.ml(100),
        mlPerUnit: Number.POSITIVE_INFINITY,
        wasteFactor: Percentage.of(0.02),
        bom: [],
      }),
    ).toThrow(InvalidDecantInputError);
  });

  it("un componente del BOM con perUnit no positivo lanza InvalidDecantInputError", () => {
    expect(() =>
      decantAvailability({
        bulkAvailable: Quantity.ml(100),
        mlPerUnit: 10,
        wasteFactor: Percentage.of(0.02),
        bom: [bomComponent({ perUnit: Quantity.units(0) })],
      }),
    ).toThrow(InvalidDecantInputError);
  });
});

describe("RN-FRA-06 · el desglose dice qué limita la disponibilidad", () => {
  it("el ejemplo de la regla: el líquido da 11, los insumos 99, y manda el líquido", () => {
    const breakdown = decantAvailabilityBreakdown({
      bulkAvailable: Quantity.ml(114.65),
      mlPerUnit: 10,
      wasteFactor: Percentage.of(0.02),
      bom: [
        bomComponent({ available: Quantity.units(99) }),
        bomComponent({ available: Quantity.units(99) }),
        bomComponent({ available: Quantity.units(199) }),
      ],
    });

    expect(breakdown).toEqual({ byLiquid: 11, bySupplies: 99, available: 11, limitedBy: "liquid" });
  });

  it("un insumo que da menos que el líquido es el que limita", () => {
    const breakdown = decantAvailabilityBreakdown({
      bulkAvailable: Quantity.ml(1_000),
      mlPerUnit: 10,
      wasteFactor: Percentage.of(0.02),
      bom: [bomComponent({ available: Quantity.units(3) }), bomComponent()],
    });

    expect(breakdown).toEqual({ byLiquid: 98, bySupplies: 3, available: 3, limitedBy: "supplies" });
  });

  it("un empate entre el líquido y el insumo se atribuye al líquido", () => {
    const breakdown = decantAvailabilityBreakdown({
      bulkAvailable: Quantity.ml(102),
      mlPerUnit: 10,
      wasteFactor: Percentage.of(0.02),
      bom: [bomComponent({ available: Quantity.units(10) })],
    });

    expect(breakdown).toEqual({ byLiquid: 10, bySupplies: 10, available: 10, limitedBy: "liquid" });
  });

  it("sin insumos que limiten, bySupplies es null y manda el líquido", () => {
    const breakdown = decantAvailabilityBreakdown({
      bulkAvailable: Quantity.ml(50),
      mlPerUnit: 10,
      wasteFactor: Percentage.of(0.02),
      bom: [],
    });

    expect(breakdown).toEqual({ byLiquid: 4, bySupplies: null, available: 4, limitedBy: "liquid" });
  });

  it("sin granel ni insumos la disponibilidad es cero", () => {
    const breakdown = decantAvailabilityBreakdown({
      bulkAvailable: Quantity.ml(0),
      mlPerUnit: 10,
      wasteFactor: Percentage.of(0.02),
      bom: [bomComponent({ available: Quantity.units(0) })],
    });

    expect(breakdown.available).toBe(0);
  });
});

describe("RN-FRA-06 · granel disponible: el frasco más grande, no la suma de los abiertos (WP-C13d)", () => {
  it("dos frascos de 6 ml no dan un decant de 10 ml: cuenta el más grande", () => {
    const bulk = largestBulkAvailable([Quantity.ml(6), Quantity.ml(6)], Quantity.ml(12));

    expect(bulk.value).toBe(6);
    expect(
      decantAvailability({
        bulkAvailable: bulk,
        mlPerUnit: 10,
        wasteFactor: Percentage.of(0.02),
        bom: [],
      }),
    ).toBe(0);
  });

  it("elige el frasco con más libre entre varios, sin importar el orden", () => {
    const bulk = largestBulkAvailable(
      [Quantity.ml(40), Quantity.ml(114.65), Quantity.ml(70)],
      Quantity.ml(500),
    );

    expect(bulk.value).toBe(114.65);
  });

  it("nunca más que el disponible de la variante (las reservas sin lote ya lo descontaron)", () => {
    const bulk = largestBulkAvailable([Quantity.ml(114.65)], Quantity.ml(30));

    expect(bulk.value).toBe(30);
  });

  it("sin frascos abiertos, cero", () => {
    expect(largestBulkAvailable([], Quantity.ml(100)).value).toBe(0);
  });
});

describe("RN-FRA-06 · la disponibilidad hacia el público es un estado, no un número (docs/frontend-spec.md §8.1)", () => {
  it.each([
    [0, "out_of_stock"],
    [-1, "out_of_stock"],
    [1, "last_units"],
    [3, "last_units"],
    [4, "available"],
    [11, "available"],
  ] as const)("%i unidades es %s", (units, state) => {
    expect(availabilityState(units)).toBe(state);
  });
});
