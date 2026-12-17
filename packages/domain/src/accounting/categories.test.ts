import { describe, expect, it } from "vitest";
import {
  checkCategoryDeactivation,
  checkChosenCategory,
  isProtectedCategory,
  SYSTEM_CATEGORY_CODES,
  type CategoryState,
} from "./categories.js";

const category = (overrides: Partial<CategoryState> = {}): CategoryState => ({
  code: null,
  direction: "out",
  active: true,
  ...overrides,
});

describe("RN-TES-08 · qué categorías protege el sistema", () => {
  it("son las que escribe: todas menos insumos, packaging y servicios", () => {
    expect(SYSTEM_CATEGORY_CODES.filter((code) => isProtectedCategory(code))).toEqual([
      "sale",
      "sale_refund",
      "deposit",
      "deposit_refund",
      "restock",
      "shipping",
      "fees",
      "personal_withdrawal",
      "personal_return",
      "other_income",
      "other_expense",
      "balance",
    ]);
  });

  it("una categoría del negocio no está protegida", () => {
    expect(isProtectedCategory(null)).toBe(false);
  });
});

describe("RN-TES-08 · elegir la categoría de un movimiento", () => {
  it("acepta una activa del mismo sentido", () => {
    expect(checkChosenCategory(category(), "out")).toEqual({ ok: true, value: undefined });
  });

  it("rechaza una del sentido contrario", () => {
    expect(checkChosenCategory(category({ direction: "in" }), "out")).toEqual({
      ok: false,
      error: { code: "CATEGORY_DIRECTION_MISMATCH" },
    });
  });

  it("rechaza una desactivada", () => {
    expect(checkChosenCategory(category({ active: false }), "out")).toEqual({
      ok: false,
      error: { code: "CATEGORY_INACTIVE" },
    });
  });

  it("«Saldos y ajustes» no se elige a mano", () => {
    expect(checkChosenCategory(category({ code: "balance", direction: null }), "in")).toEqual({
      ok: false,
      error: { code: "CATEGORY_RESERVED" },
    });
  });
});

describe("RN-TES-08 · desactivar una categoría", () => {
  it("se desactiva una del negocio o una del v2 que el sistema no escribe", () => {
    expect(checkCategoryDeactivation(category())).toEqual({ ok: true, value: undefined });
    expect(checkCategoryDeactivation(category({ code: "services" }))).toEqual({
      ok: true,
      value: undefined,
    });
  });

  it("no se desactiva una que escribe el sistema", () => {
    expect(checkCategoryDeactivation(category({ code: "personal_withdrawal" }))).toEqual({
      ok: false,
      error: { code: "CATEGORY_PROTECTED" },
    });
  });
});
