import { describe, expect, it } from "vitest";
import {
  balanceAfter,
  isOpenable,
  isTerminalSealedLot,
  lotRef,
  parseSignedQuantity,
  safeQuantity,
  signedQuantity,
} from "./inventoryView";

// WP-E06 · RN-LOT-01 (la unidad del lote no cambia), RN-LOT-02 (qué lote se abre), RN-LOT-03 (un
// sellado abierto es terminal) y RF-INV-04 (ajuste con signo); docs/domain-contracts.md (Quantity).

describe("RF-INV-04 · la cantidad del ajuste se interpreta según la unidad del lote (WP-E06)", () => {
  it("acepta un entero con signo en un lote de unidades", () => {
    expect(parseSignedQuantity("-2", "unit")).toEqual({ ok: true, value: -2 });
    expect(parseSignedQuantity("+3", "unit")).toEqual({ ok: true, value: 3 });
  });

  it("rechaza decimales en un lote de unidades (RN-LOT-01)", () => {
    const parsed = parseSignedQuantity("1,5", "unit");
    expect(parsed).toEqual({
      ok: false,
      message: "Este lote se mide en unidades enteras: la cantidad no puede tener decimales.",
    });
  });

  it("acepta coma o punto decimal en mililitros, hasta tres decimales", () => {
    expect(parseSignedQuantity("-2,5", "ml")).toEqual({ ok: true, value: -2.5 });
    expect(parseSignedQuantity("0.125", "ml")).toEqual({ ok: true, value: 0.125 });
  });

  it("rechaza cuatro decimales en mililitros", () => {
    expect(parseSignedQuantity("0,1234", "ml")).toEqual({
      ok: false,
      message: "La cantidad admite hasta 3 decimales.",
    });
  });

  it("rechaza vacío, cero y texto", () => {
    expect(parseSignedQuantity("  ", "ml").ok).toBe(false);
    expect(parseSignedQuantity("0", "ml")).toEqual({
      ok: false,
      message: "La cantidad del ajuste no puede ser cero.",
    });
    expect(parseSignedQuantity("dos", "unit").ok).toBe(false);
  });
});

describe("docs/domain-contracts.md · las cantidades no acumulan error de coma flotante (WP-E06)", () => {
  it("0,3 menos 0,1 da 0,2 en mililitros", () => {
    expect(balanceAfter(0.3, -0.1, "ml")).toBe(0.2);
  });

  it("sumar a un lote de unidades da el entero esperado", () => {
    expect(balanceAfter(3, -1, "unit")).toBe(2);
  });

  it("un valor que la unidad no admite se muestra como guion y no rompe la pantalla", () => {
    expect(safeQuantity(1.5, "unit")).toBe("—");
  });

  it("el signo positivo es explícito y el negativo lo trae el formato", () => {
    expect(signedQuantity(5, "unit")).toBe("+5 unidades");
    expect(signedQuantity(-0.15, "ml")).toBe("-0,15 ml");
    expect(signedQuantity(-1, "unit")).toBe("-1 unidad");
    expect(signedQuantity(-2, "unit")).toBe("-2 unidades");
  });
});

describe("RN-LOT-02, RN-LOT-03 · qué lote se puede abrir y cuál es terminal (WP-E06)", () => {
  it("se abre un lote en unidades, disponible y con saldo", () => {
    expect(isOpenable({ status: "available", uom: "unit", onHand: 1 })).toBe(true);
  });

  it("no se abre uno agotado, en cuarentena, ya abierto ni de granel", () => {
    expect(isOpenable({ status: "available", uom: "unit", onHand: 0 })).toBe(false);
    expect(isOpenable({ status: "quarantine", uom: "unit", onHand: 2 })).toBe(false);
    expect(isOpenable({ status: "open_for_decant", uom: "unit", onHand: 1 })).toBe(false);
    expect(isOpenable({ status: "available", uom: "ml", onHand: 100 })).toBe(false);
  });

  it("un sellado abierto es terminal; el granel hijo, que comparte el estado, no", () => {
    expect(isTerminalSealedLot({ status: "open_for_decant", uom: "unit" })).toBe(true);
    expect(isTerminalSealedLot({ status: "open_for_decant", uom: "ml" })).toBe(false);
  });

  it("un lote sin código se nombra con su id corto", () => {
    expect(lotRef({ id: "11111111-1111-4111-a111-111111111111", lotCode: null })).toBe("#11111111");
    expect(lotRef({ id: "11111111-1111-4111-a111-111111111111", lotCode: "DEV-01" })).toBe(
      "DEV-01",
    );
  });
});
