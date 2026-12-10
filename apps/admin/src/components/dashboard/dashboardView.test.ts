import { describe, expect, it } from "vitest";
import { barWidths, dayLabel } from "./dashboardView";

describe("WP-E15 · el gráfico de 7 días (RN-VTA-03)", () => {
  it("la barra más larga es la del día que más vendió y una venta chica se sigue viendo", () => {
    expect(barWidths(["0", "500", "9007199254740993000", "4503599627370496500"])).toEqual([
      0, 1, 100, 50,
    ]);
  });

  it("sin ventas no hay barras", () => {
    expect(barWidths(["0", "0"])).toEqual([0, 0]);
  });

  it("el día es el que manda la API, sin correrlo de zona", () => {
    expect(dayLabel("2026-12-01")).toBe("01/12");
  });
});
