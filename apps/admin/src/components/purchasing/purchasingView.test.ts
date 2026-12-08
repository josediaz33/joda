import { describe, expect, it } from "vitest";
import { Quantity, costReceipt } from "@joda/domain";
import {
  canConvertScenario,
  canPostReceipt,
  parseFxText,
  parseMinorText,
  parseQuantityText,
  previewReceipt,
  purchaseOrderActions,
  type ReceiptPreviewInput,
} from "./purchasingView";

const ALL = [
  "market.purchase_order:read",
  "market.purchase_order:write",
  "market.purchase_order:approve",
];

describe("RN-EST-01 · el admin ofrece solo las transiciones que la máquina de la orden admite", () => {
  it("un borrador se envía a aprobación o se cancela", () => {
    expect(purchaseOrderActions("draft", ALL).map((a) => a.to)).toEqual([
      "pending_approval",
      "cancelled",
    ]);
  });

  it("esperando aprobación se aprueba (con :approve), se devuelve a borrador o se cancela", () => {
    expect(purchaseOrderActions("pending_approval", ALL).map((a) => a.to)).toEqual([
      "approved",
      "draft",
      "cancelled",
    ]);
    expect(
      purchaseOrderActions("pending_approval", ["market.purchase_order:write"]).map((a) => a.to),
    ).toEqual(["draft", "cancelled"]);
  });

  it("recibida en parte o recibida no tiene botones: recibir lo hace la recepción", () => {
    expect(purchaseOrderActions("partially_received", ALL)).toEqual([]);
    expect(purchaseOrderActions("received", ALL)).toEqual([]);
    expect(purchaseOrderActions("cancelled", ALL)).toEqual([]);
  });

  it("solo lectura no ofrece nada", () => {
    expect(purchaseOrderActions("approved", ["market.purchase_order:read"])).toEqual([]);
  });

  it("cancelar y devolver a borrador piden motivo", () => {
    const reasons = purchaseOrderActions("pending_approval", ALL).filter((a) => a.needsReason);
    expect(reasons.map((a) => a.to)).toEqual(["draft", "cancelled"]);
  });
});

describe("docs/security-spec.md §2.1 · qué acciones de compras ofrece cada rol", () => {
  it("convertir un escenario pide los cuatro permisos que comprueba el servicio (WP-C16b)", () => {
    expect(
      canConvertScenario([
        "market.sourcing:write",
        "market.purchase_order:write",
        "market.purchase_order:read",
        "market.supplier:read",
      ]),
    ).toBe(true);
    expect(canConvertScenario(["market.sourcing:write", "market.purchase_order:write"])).toBe(
      false,
    );
  });

  it("contabilizar pide :receive y :read; el depósito (solo :receive) no contabiliza", () => {
    expect(canPostReceipt(["market.purchase_order:receive", "market.purchase_order:read"])).toBe(
      true,
    );
    expect(canPostReceipt(["market.purchase_order:receive"])).toBe(false);
  });
});

describe("RN-DIN-01 · los números que escribe una persona siguen la convención con la que se muestran (es-PY)", () => {
  it("coma decimal y punto solo de miles: «140,5» y «1.200» en USD", () => {
    expect(parseMinorText("140,5", "USD")).toBe("14050");
    expect(parseMinorText("140,50", "USD")).toBe("14050");
    expect(parseMinorText("1.200", "USD")).toBe("120000");
    expect(parseMinorText("1.200,75", "USD")).toBe("120075");
    expect(parseMinorText("35", "USD")).toBe("3500");
    expect(parseMinorText("150.000", "PYG")).toBe("150000");
  });

  it("un punto que no separa grupos de tres dígitos es ambiguo y se rechaza, no se lee como miles", () => {
    expect(parseMinorText("140.50", "USD")).toBeNull();
    expect(parseMinorText("12.5", "USD")).toBeNull();
    expect(parseMinorText("1.5", "USD")).toBeNull();
    expect(parseMinorText("1.20.000", "USD")).toBeNull();
  });

  it("rechaza más decimales que los de la moneda, texto y vacío", () => {
    expect(parseMinorText("1,234", "USD")).toBeNull();
    expect(parseMinorText("1,5", "PYG")).toBeNull();
    expect(parseMinorText("abc", "USD")).toBeNull();
    expect(parseMinorText("", "USD")).toBeNull();
  });

  it("el tipo de cambio sigue la misma convención", () => {
    expect(parseFxText("7300")).toBe("7300");
    expect(parseFxText("7.300")).toBe("7300");
    expect(parseFxText("7.300,25")).toBe("7300.25");
    expect(parseFxText("7300.5")).toBeNull();
    expect(parseFxText("0")).toBeNull();
    expect(parseFxText("0,00")).toBeNull();
    expect(parseFxText("x")).toBeNull();
    expect(parseFxText("0500")).toBeNull();
    expect(parseFxText("0,5")).toBe("0.5");
  });

  it("sin ceros a la izquierda: «0.500» no son quinientos", () => {
    expect(parseQuantityText("0.500")).toBeNull();
    expect(parseQuantityText("0500")).toBeNull();
    expect(parseMinorText("0.500", "USD")).toBeNull();
    expect(parseQuantityText("0")).toBe("0");
    expect(parseQuantityText("0,5")).toBe("0.5");
  });

  it("la cantidad recibida también: «1.000» son mil, como muestra formatQuantity", () => {
    expect(parseQuantityText("1.000")).toBe("1000");
    expect(parseQuantityText("12,5")).toBe("12.5");
    expect(parseQuantityText("6")).toBe("6");
    expect(parseQuantityText("1.5")).toBeNull();
    expect(parseQuantityText("1,2345")).toBeNull();
  });
});

function input(overrides: Partial<ReceiptPreviewInput> = {}): ReceiptPreviewInput {
  return {
    currency: "USD",
    fxRateToPyg: "7300",
    freightMinor: "3500",
    customsMinor: "0",
    otherCostsMinor: "0",
    method: "by_value",
    lines: [
      { id: "a", qty: "6", uom: "unit", unitPriceMinor: "14000" },
      { id: "b", qty: "4", uom: "unit", unitPriceMinor: "21500" },
    ],
    ...overrides,
  };
}

describe("RN-REC-02 · frontend-spec.md §8.7: la vista previa es el mismo costeo que hace la API", () => {
  it("coincide línea por línea con costReceipt de packages/domain", () => {
    const preview = previewReceipt(input());
    const expected = costReceipt({
      currency: "USD",
      fxRateToPyg: 7300,
      freightMinor: 3500n,
      customsMinor: 0n,
      otherCostsMinor: 0n,
      method: "by_value",
      lines: [
        { id: "a", qty: Quantity.units(6), unitPriceMinor: 14000n },
        { id: "b", qty: Quantity.units(4), unitPriceMinor: 21500n },
      ],
    });
    if (preview.status !== "ok" || !expected.ok) throw new Error("esperaba un costeo");
    expect(preview.totalLandedCostPyg).toBe(expected.value.totalLandedCostPyg.minor.toString());
    expect(preview.lines.map((l) => l.unitLandedCostPyg)).toEqual(
      expected.value.lines.map((l) => l.unitLandedCostPyg.minor.toString()),
    );
  });

  it("cargar flete sube el costo puesto: se recalcula en vivo", () => {
    const without = previewReceipt(input({ freightMinor: "0" }));
    const withFreight = previewReceipt(input({ freightMinor: "50000" }));
    if (without.status !== "ok" || withFreight.status !== "ok") throw new Error("esperaba ok");
    expect(BigInt(withFreight.totalLandedCostPyg)).toBeGreaterThan(
      BigInt(without.totalLandedCostPyg),
    );
  });

  it("con el precio de venta de la variante proyecta ganancia y margen netos de IVA (RN-SRC-02)", () => {
    const preview = previewReceipt(
      input({
        freightMinor: "0",
        fxRateToPyg: "1",
        lines: [
          {
            id: "a",
            qty: "1",
            uom: "unit",
            unitPriceMinor: "100",
            sale: { pricePyg: "1100", vatRate: "iva_10" },
          },
        ],
      }),
    );
    if (preview.status !== "ok") throw new Error("esperaba ok");
    // USD 1,00 a fx 1 = Gs. 1; neto 1.000 − 1 = 999; 99,9%.
    expect(preview.lines[0]).toMatchObject({ profitPyg: "999", marginPct: 99.9 });
  });

  it("sin precio de venta (sin permiso de catálogo) no inventa un margen", () => {
    const preview = previewReceipt(input());
    if (preview.status !== "ok") throw new Error("esperaba ok");
    expect(preview.lines[0]).toMatchObject({ profitPyg: null, marginPct: null });
  });

  it("sin tipo de cambio todavía no calcula y lo pide", () => {
    expect(previewReceipt(input({ fxRateToPyg: "" }))).toMatchObject({ status: "incomplete" });
  });

  it("una orden en guaraníes exige tipo de cambio 1", () => {
    expect(previewReceipt(input({ currency: "PYG", fxRateToPyg: "2" }))).toMatchObject({
      status: "error",
    });
  });

  it("manual: falta el gasto de una línea → incompleto; la suma no cierra → error del dominio", () => {
    expect(
      previewReceipt(
        input({
          method: "manual",
          lines: [
            { id: "a", qty: "6", uom: "unit", unitPriceMinor: "14000", manualAmountMinor: "1000" },
            { id: "b", qty: "4", uom: "unit", unitPriceMinor: "21500" },
          ],
        }),
      ),
    ).toMatchObject({ status: "incomplete" });
    expect(
      previewReceipt(
        input({
          method: "manual",
          lines: [
            { id: "a", qty: "6", uom: "unit", unitPriceMinor: "14000", manualAmountMinor: "1000" },
            { id: "b", qty: "4", uom: "unit", unitPriceMinor: "21500", manualAmountMinor: "1000" },
          ],
        }),
      ),
    ).toMatchObject({ status: "error", message: expect.stringMatching(/no suman/) });
  });

  it("por cantidad con unidades y ml mezclados da el mensaje del dominio", () => {
    expect(
      previewReceipt(
        input({
          method: "by_unit",
          lines: [
            { id: "a", qty: "6", uom: "unit", unitPriceMinor: "14000" },
            { id: "b", qty: "50", uom: "ml", unitPriceMinor: "200" },
          ],
        }),
      ),
    ).toMatchObject({ status: "error", message: expect.stringMatching(/unidades y en ml/) });
  });

  it("una cantidad que el dominio rechaza no rompe la pantalla", () => {
    expect(
      previewReceipt(input({ lines: [{ id: "a", qty: "1.5", uom: "unit", unitPriceMinor: "1" }] })),
    ).toMatchObject({ status: "error" });
  });
});
