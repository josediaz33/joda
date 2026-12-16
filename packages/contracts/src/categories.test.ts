import { describe, expect, it } from "vitest";
import { createMovementCategoryInput, renameMovementCategoryInput } from "./categories.js";
import { recordCashMovementInput } from "./cashbox.js";

const ID = "30000000-0000-4000-8000-000000000001";
const CASH = {
  sessionId: ID,
  direction: "out",
  currency: "PYG",
  amountMinor: "1000",
  concept: "Bolsas",
};

describe("RN-TES-08 · entradas de las categorías (docs/api-conventions.md §7)", () => {
  it("crear pide nombre y sentido, y no deja elegir el código del sistema", () => {
    expect(
      createMovementCategoryInput.safeParse({ name: " Alquiler ", direction: "out" }).data,
    ).toEqual({ name: "Alquiler", direction: "out" });
    expect(
      createMovementCategoryInput.safeParse({ name: "Venta 2", direction: "in", code: "sale" })
        .success,
    ).toBe(false);
  });

  it("renombrar no deja cambiar el sentido", () => {
    expect(
      renameMovementCategoryInput.safeParse({ id: ID, name: "Otro", direction: "in" }).success,
    ).toBe(false);
  });

  it("el movimiento de caja acepta la categoría o ninguna", () => {
    expect(recordCashMovementInput.safeParse(CASH).success).toBe(true);
    expect(recordCashMovementInput.safeParse({ ...CASH, categoryId: ID }).success).toBe(true);
    expect(recordCashMovementInput.safeParse({ ...CASH, categoryId: "venta" }).success).toBe(false);
  });
});
