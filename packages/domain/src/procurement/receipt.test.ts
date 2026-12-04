import { describe, expect, it } from "vitest";
import { InvalidLandedCostInputError } from "../shared/errors.js";
import { Money } from "../shared/money.js";
import { Quantity } from "../shared/quantity.js";
import {
  checkReceiptQuantities,
  checkReceiptSerials,
  costReceipt,
  orderStatusAfterReceipt,
  receiptAccountingEvent,
  type ReceiptCostInput,
} from "./receipt.js";

const units = (n: number) => Quantity.units(n);

describe("RN-REC-02 · RF-MKT-04 recibir de más de lo pedido se rechaza", () => {
  const line = (ordered: number, alreadyReceived: number, receiving: number, lineId = "L1") => ({
    lineId,
    ordered: units(ordered),
    alreadyReceived: units(alreadyReceived),
    receiving: units(receiving),
  });

  it("acepta una recepción parcial y la que cierra justo lo que falta", () => {
    expect(checkReceiptQuantities([line(10, 0, 4)])).toEqual({ ok: true, value: true });
    expect(checkReceiptQuantities([line(10, 6, 4)])).toEqual({ ok: true, value: true });
  });

  it("rechaza recibir más de lo que falta y dice cuánto faltaba", () => {
    const result = checkReceiptQuantities([line(10, 6, 5)]);

    expect(result).toEqual({
      ok: false,
      error: {
        code: "OVER_RECEIPT",
        lineId: "L1",
        pending: units(4),
        receiving: units(5),
      },
    });
  });

  it("rechaza recibir una línea ya completa", () => {
    const result = checkReceiptQuantities([line(3, 3, 1)]);

    expect(result.ok).toBe(false);
  });

  it("rechaza la misma línea de la orden dos veces en una recepción", () => {
    const result = checkReceiptQuantities([line(10, 0, 2, "L1"), line(10, 0, 3, "L1")]);

    expect(result).toEqual({ ok: false, error: { code: "DUPLICATE_LINE", lineId: "L1" } });
  });

  it("rechaza una cantidad en cero", () => {
    const result = checkReceiptQuantities([line(10, 0, 0)]);

    expect(result).toEqual({ ok: false, error: { code: "NON_POSITIVE_QUANTITY", lineId: "L1" } });
  });

  it("compara en mililitros con la grilla de milésimas", () => {
    const result = checkReceiptQuantities([
      {
        lineId: "G1",
        ordered: Quantity.ml(100.3),
        alreadyReceived: Quantity.ml(0.1),
        receiving: Quantity.ml(100.2),
      },
    ]);

    expect(result.ok).toBe(true);
  });
});

describe("RN-REC-04 · RN-SER-02/03 una recepción serializada lleva un número de serie por unidad", () => {
  it("una variante sin serie y sin seriales no pide nada", () => {
    const result = checkReceiptSerials({
      variantIsSerialized: false,
      qty: units(5),
      serialNumbers: [],
      stage: "post",
    });

    expect(result.ok).toBe(true);
  });

  it("una variante que no es serializada y llega con seriales se rechaza (RN-SER-02)", () => {
    const result = checkReceiptSerials({
      variantIsSerialized: false,
      qty: units(1),
      serialNumbers: ["A-1"],
      stage: "draft",
    });

    expect(result).toEqual({ ok: false, error: { code: "SERIALS_NOT_ALLOWED" } });
  });

  it("al contabilizar acepta exactamente un número por unidad", () => {
    const result = checkReceiptSerials({
      variantIsSerialized: true,
      qty: units(3),
      serialNumbers: ["A-1", "A-2", "A-3"],
      stage: "post",
    });

    expect(result.ok).toBe(true);
  });

  it("al contabilizar rechaza que falten o sobren números", () => {
    const base = { variantIsSerialized: true, qty: units(3), stage: "post" } as const;

    expect(checkReceiptSerials({ ...base, serialNumbers: ["A-1", "A-2"] })).toEqual({
      ok: false,
      error: { code: "SERIAL_COUNT_MISMATCH", expected: 3, actual: 2 },
    });
    expect(checkReceiptSerials({ ...base, serialNumbers: ["A-1", "A-2", "A-3", "A-4"] })).toEqual({
      ok: false,
      error: { code: "SERIAL_COUNT_MISMATCH", expected: 3, actual: 4 },
    });
  });

  it("en el borrador alcanza con que no sobren: el depósito sigue desempacando", () => {
    const base = { variantIsSerialized: true, qty: units(3), stage: "draft" } as const;

    expect(checkReceiptSerials({ ...base, serialNumbers: [] }).ok).toBe(true);
    expect(checkReceiptSerials({ ...base, serialNumbers: ["A-1", "A-2"] }).ok).toBe(true);
    expect(checkReceiptSerials({ ...base, serialNumbers: ["A-1", "A-2", "A-3", "A-4"] })).toEqual({
      ok: false,
      error: { code: "SERIAL_COUNT_MISMATCH", expected: 3, actual: 4 },
    });
  });

  it("rechaza un número repetido dentro de la línea", () => {
    const result = checkReceiptSerials({
      variantIsSerialized: true,
      qty: units(2),
      serialNumbers: ["A-1", "A-1"],
      stage: "post",
    });

    expect(result).toEqual({ ok: false, error: { code: "DUPLICATE_SERIAL", serialNumber: "A-1" } });
  });
});

describe("RN-REC-03 · RN-COS-01/02/03 costo puesto de cada lote con los gastos prorrateados", () => {
  const base = {
    currency: "USD",
    fxRateToPyg: 7000,
    freightMinor: 0n,
    customsMinor: 0n,
    otherCostsMinor: 0n,
    method: "by_value",
  } as const satisfies Partial<ReceiptCostInput>;

  function cost(input: Partial<ReceiptCostInput> & Pick<ReceiptCostInput, "lines">) {
    return costReceipt({ ...base, ...input });
  }

  it("ejemplo de RN-COS-01: frasco de USD 190,00 con USD 15,00 de gastos, dólar a 7.300, da Gs. 1.496.500", () => {
    const result = cost({
      fxRateToPyg: 7300,
      freightMinor: 1_500n,
      lines: [{ id: "A", qty: units(1), unitPriceMinor: 19_000n }],
    });

    expect(result.ok && result.value.lines[0]).toMatchObject({
      landedCostPyg: Money.pyg(1_496_500n),
      supplierPricePyg: Money.pyg(1_387_000n),
      allocatedFreightPyg: Money.pyg(109_500n),
      unitLandedCostPyg: Money.pyg(1_496_500n),
    });
  });

  it("suma flete, despacho y otros antes de repartir, y la suma de las partes es el total", () => {
    const result = cost({
      freightMinor: 500n,
      customsMinor: 100n,
      otherCostsMinor: 100n,
      lines: [
        { id: "A", qty: units(2), unitPriceMinor: 10_000n },
        { id: "B", qty: units(1), unitPriceMinor: 10_000n },
      ],
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const [a, b] = result.value.lines;
    // 700 en proporción 20.000 : 10.000 → 466,67 y 233,33; el mayor resto lleva la unidad a A.
    expect([a!.allocatedExpenses, b!.allocatedExpenses]).toEqual([
      Money.of(467n, "USD"),
      Money.of(233n, "USD"),
    ]);
    expect(a!.allocatedExpenses.plus(b!.allocatedExpenses)).toEqual(Money.of(700n, "USD"));
    expect(a).toMatchObject({
      landedCostPyg: Money.pyg(1_432_690n),
      supplierPricePyg: Money.pyg(1_400_000n),
      allocatedFreightPyg: Money.pyg(32_690n),
      unitLandedCostPyg: Money.pyg(716_345n),
    });
    expect(b).toMatchObject({
      landedCostPyg: Money.pyg(716_310n),
      supplierPricePyg: Money.pyg(700_000n),
      allocatedFreightPyg: Money.pyg(16_310n),
    });
  });

  it("los totales cierran: costo puesto = precio del proveedor + gastos, al guaraní", () => {
    const result = cost({
      freightMinor: 500n,
      customsMinor: 100n,
      otherCostsMinor: 100n,
      lines: [
        { id: "A", qty: units(2), unitPriceMinor: 10_000n },
        { id: "B", qty: units(1), unitPriceMinor: 10_000n },
      ],
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const { totalSupplierPricePyg, totalAllocatedFreightPyg, totalLandedCostPyg } = result.value;
    expect(totalSupplierPricePyg).toEqual(Money.pyg(2_100_000n));
    expect(totalAllocatedFreightPyg).toEqual(Money.pyg(49_000n));
    expect(totalLandedCostPyg).toEqual(Money.pyg(2_149_000n));
    expect(totalSupplierPricePyg.plus(totalAllocatedFreightPyg)).toEqual(totalLandedCostPyg);
  });

  it("by_unit reparte por cantidad y no por valor", () => {
    const result = cost({
      method: "by_unit",
      freightMinor: 400n,
      lines: [
        { id: "X", qty: units(1), unitPriceMinor: 10_000n },
        { id: "Y", qty: units(3), unitPriceMinor: 10_000n },
      ],
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.lines.map((line) => line.allocatedExpenses.minor)).toEqual([100n, 300n]);
    expect(result.value.lines[1]).toMatchObject({
      landedCostPyg: Money.pyg(2_121_000n),
      unitLandedCostPyg: Money.pyg(707_000n),
    });
  });

  it("by_volume reparte por el volumen que trae cada línea", () => {
    const result = cost({
      method: "by_volume",
      freightMinor: 300n,
      lines: [
        { id: "A", qty: units(1), unitPriceMinor: 1_000n, volume: 100 },
        { id: "B", qty: units(1), unitPriceMinor: 1_000n, volume: 200 },
      ],
    });

    expect(result.ok && result.value.lines.map((line) => line.allocatedExpenses.minor)).toEqual([
      100n,
      200n,
    ]);
  });

  it("by_volume sin volumen en una línea es un fallo del negocio", () => {
    const result = cost({
      method: "by_volume",
      freightMinor: 300n,
      lines: [{ id: "A", qty: units(1), unitPriceMinor: 1_000n }],
    });

    expect(result).toEqual({ ok: false, error: { code: "MISSING_VOLUME", lineId: "A" } });
  });

  it("manual respeta lo que el operador fijó por línea y exige que sume el total", () => {
    const lines = [
      { id: "A", qty: units(1), unitPriceMinor: 1_000n, manualAmountMinor: 250n },
      { id: "B", qty: units(1), unitPriceMinor: 1_000n, manualAmountMinor: 50n },
    ];

    const exact = cost({ method: "manual", freightMinor: 300n, lines });
    const short = cost({ method: "manual", freightMinor: 400n, lines });

    expect(exact.ok && exact.value.lines.map((line) => line.allocatedExpenses.minor)).toEqual([
      250n,
      50n,
    ]);
    expect(short).toMatchObject({ ok: false, error: { code: "MANUAL_SUM_MISMATCH" } });
  });

  it("manual sin gastos igual valida los montos de las líneas", () => {
    const result = cost({
      method: "manual",
      lines: [{ id: "A", qty: units(1), unitPriceMinor: 1_000n, manualAmountMinor: 10n }],
    });

    expect(result).toMatchObject({ ok: false, error: { code: "MANUAL_SUM_MISMATCH" } });
  });

  it("manual sin el monto de una línea es un fallo del negocio", () => {
    const result = cost({
      method: "manual",
      freightMinor: 100n,
      lines: [{ id: "A", qty: units(1), unitPriceMinor: 1_000n }],
    });

    expect(result).toEqual({ ok: false, error: { code: "MISSING_MANUAL_AMOUNT", lineId: "A" } });
  });

  it("sin gastos no hay nada que repartir, ni siquiera entre líneas sin valor", () => {
    const result = cost({ lines: [{ id: "A", qty: units(2), unitPriceMinor: 0n }] });

    expect(result.ok && result.value.lines[0]).toMatchObject({
      landedCostPyg: Money.pyg(0n),
      allocatedFreightPyg: Money.pyg(0n),
    });
  });

  it("gastos que repartir entre líneas sin valor no tienen sobre qué prorratear", () => {
    const result = cost({
      freightMinor: 100n,
      lines: [{ id: "A", qty: units(2), unitPriceMinor: 0n }],
    });

    expect(result).toEqual({ ok: false, error: { code: "ZERO_TOTAL_WEIGHT" } });
  });

  it("by_unit con una línea en unidades y otra en ml no se puede repartir", () => {
    const result = cost({
      method: "by_unit",
      freightMinor: 100n,
      lines: [
        { id: "A", qty: units(1), unitPriceMinor: 1_000n },
        { id: "B", qty: Quantity.ml(125), unitPriceMinor: 10n },
      ],
    });

    expect(result).toMatchObject({ ok: false, error: { code: "LINE_UOM_MISMATCH", lineId: "B" } });
  });

  it("una línea en mililitros: el precio es por ml y el costo unitario sale del total", () => {
    const result = cost({
      fxRateToPyg: 7300,
      lines: [{ id: "G", qty: Quantity.ml(125.5), unitPriceMinor: 100n }],
    });

    // 125,5 ml × USD 1,00 = USD 125,50 → × 7.300 = Gs. 916.150; por ml, 916.150 / 125,5 = 7.300.
    expect(result.ok && result.value.lines[0]).toMatchObject({
      landedCostPyg: Money.pyg(916_150n),
      unitLandedCostPyg: Money.pyg(7_300n),
    });
  });

  it("una orden en guaraníes no convierte: fx 1 y el costo puesto es precio más gastos", () => {
    const result = cost({
      currency: "PYG",
      fxRateToPyg: 1,
      freightMinor: 10_000n,
      lines: [{ id: "A", qty: units(2), unitPriceMinor: 50_000n }],
    });

    expect(result.ok && result.value.lines[0]).toMatchObject({
      landedCostPyg: Money.pyg(110_000n),
      supplierPricePyg: Money.pyg(100_000n),
      allocatedFreightPyg: Money.pyg(10_000n),
      unitLandedCostPyg: Money.pyg(55_000n),
    });
  });

  it("una orden en guaraníes con otro tipo de cambio es un argumento fuera de rango", () => {
    expect(() =>
      cost({
        currency: "PYG",
        fxRateToPyg: 7300,
        lines: [{ id: "A", qty: units(1), unitPriceMinor: 1_000n }],
      }),
    ).toThrow(InvalidLandedCostInputError);
  });

  it("un tipo de cambio inválido en moneda extranjera es un argumento fuera de rango", () => {
    expect(() =>
      cost({ fxRateToPyg: 0, lines: [{ id: "A", qty: units(1), unitPriceMinor: 1_000n }] }),
    ).toThrow(InvalidLandedCostInputError);
  });

  it("un gasto negativo es un argumento fuera de rango", () => {
    expect(() =>
      cost({
        freightMinor: -1n,
        lines: [{ id: "A", qty: units(1), unitPriceMinor: 1_000n }],
      }),
    ).toThrow(InvalidLandedCostInputError);
  });

  it("una recepción sin líneas no tiene nada que costear", () => {
    expect(cost({ lines: [] })).toEqual({ ok: false, error: { code: "EMPTY_LINES" } });
  });
});

describe("RN-REC-02 · RN-EST-01 estado de la orden después de recibir", () => {
  it("con todas las líneas completas, la orden queda recibida", () => {
    expect(
      orderStatusAfterReceipt([
        { ordered: units(2), received: units(2) },
        { ordered: units(1), received: units(1) },
      ]),
    ).toBe("received");
  });

  it("si falta algo en alguna línea, queda parcialmente recibida", () => {
    expect(
      orderStatusAfterReceipt([
        { ordered: units(2), received: units(2) },
        { ordered: units(3), received: units(1) },
      ]),
    ).toBe("partially_received");
  });
});

describe("RN-REC-03 · RN-CTB-05 evento contable de la recepción", () => {
  it("lleva los tres importes de la regla receipt.posted y cuadra: costo puesto = proveedor + gastos", () => {
    const costed = costReceipt({
      currency: "USD",
      fxRateToPyg: 7300,
      freightMinor: 1_500n,
      customsMinor: 0n,
      otherCostsMinor: 0n,
      method: "by_value",
      lines: [{ id: "A", qty: units(1), unitPriceMinor: 19_000n }],
    });
    if (!costed.ok) throw new Error("el costeo del ejemplo no puede fallar");

    const event = receiptAccountingEvent({ id: "rec-1", purchaseOrderId: "po-1" }, costed.value);

    expect(event).toEqual({
      eventCode: "receipt.posted",
      sourceType: "goods_receipt",
      sourceId: "rec-1",
      payload: {
        landed_cost_pyg: "1496500",
        supplier_payable_pyg: "1387000",
        freight_paid_pyg: "109500",
        goods_receipt_id: "rec-1",
        purchase_order_id: "po-1",
      },
    });
    expect(
      BigInt(event.payload.supplier_payable_pyg) + BigInt(event.payload.freight_paid_pyg),
    ).toBe(BigInt(event.payload.landed_cost_pyg));
  });
});
