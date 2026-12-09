import { describe, expect, it } from "vitest";
import { estimateSaleOrder, type EstimateLineInput } from "./saleEstimate";

// WP-E08d · el total estimado del pedido nuevo sale de `priceSaleOrder` del dominio
// (docs/frontend-spec.md §8.8): estos casos fijan cuándo hay total y qué devuelve la pantalla.

function line(overrides: Partial<EstimateLineInput> = {}): EstimateLineInput {
  return { variant: { pricePyg: "1100000", vatRate: "iva_10" }, qty: "1", ...overrides };
}

describe("RN-VTA-01 · total = subtotal − descuento, con el IVA incluido de cada tasa (WP-E08d)", () => {
  it("con líneas de las tres tasas desglosa el IVA contenido y el exento", () => {
    expect(
      estimateSaleOrder(
        [
          line(),
          line({ variant: { pricePyg: "210000", vatRate: "iva_5" }, qty: "2" }),
          line({ variant: { pricePyg: "50000", vatRate: "exenta" } }),
        ],
        "",
      ),
    ).toEqual({
      kind: "ready",
      subtotalPyg: "1570000",
      discountPyg: "0",
      totalPyg: "1570000",
      vat10Pyg: "100000",
      vat5Pyg: "20000",
      exemptPyg: "50000",
    });
  });

  it("el descuento escrito con puntos de miles baja el total y el IVA contenido", () => {
    expect(estimateSaleOrder([line()], "110.000")).toEqual({
      kind: "ready",
      subtotalPyg: "1100000",
      discountPyg: "110000",
      totalPyg: "990000",
      vat10Pyg: "90000",
      vat5Pyg: "0",
      exemptPyg: "0",
    });
  });

  it("la cantidad escrita con espacios alrededor cuenta igual", () => {
    expect(estimateSaleOrder([line({ qty: " 3 " })], "")).toMatchObject({
      kind: "ready",
      totalPyg: "3300000",
    });
  });
});

describe("RN-VTA-01 · sin pedido completo no hay total que mostrar ni mandar (WP-E08d)", () => {
  it("sin líneas", () => {
    expect(estimateSaleOrder([], "")).toEqual({ kind: "incomplete" });
  });

  it("con una línea sin variante elegida, aunque otra esté completa", () => {
    expect(estimateSaleOrder([line(), line({ variant: undefined })], "")).toEqual({
      kind: "incomplete",
    });
  });

  it("con una cantidad que no es un entero positivo", () => {
    expect(estimateSaleOrder([line({ qty: "0" })], "")).toEqual({ kind: "incomplete" });
    expect(estimateSaleOrder([line({ qty: "1,5" })], "")).toEqual({ kind: "incomplete" });
    expect(estimateSaleOrder([line({ qty: "" })], "")).toEqual({ kind: "incomplete" });
  });

  it("con un precio de catálogo que no son guaraníes enteros", () => {
    expect(estimateSaleOrder([line({ variant: { pricePyg: "", vatRate: "iva_10" } })], "")).toEqual(
      { kind: "incomplete" },
    );
  });

  it("con un descuento que no son solo dígitos", () => {
    expect(estimateSaleOrder([line()], "10%")).toEqual({ kind: "invalid-discount" });
  });
});

describe("RN-VTA-01, caso borde 19 · el dominio rechaza el pedido, la pantalla no lo trunca (WP-E08d)", () => {
  it("un descuento mayor al subtotal no da un total negativo ni cero", () => {
    expect(estimateSaleOrder([line()], "1100001")).toEqual({
      kind: "rejected",
      code: "NEGATIVE_TOTAL",
    });
  });

  it("un descuento igual al subtotal deja el total en cero", () => {
    expect(estimateSaleOrder([line()], "1100000")).toMatchObject({
      kind: "ready",
      totalPyg: "0",
      vat10Pyg: "0",
    });
  });

  it("un subtotal por encima del máximo técnico se rechaza", () => {
    expect(
      estimateSaleOrder(
        [line({ variant: { pricePyg: "9000000001", vatRate: "iva_10" }, qty: "1" })],
        "",
      ),
    ).toEqual({ kind: "rejected", code: "SUBTOTAL_TOO_LARGE" });
  });
});
