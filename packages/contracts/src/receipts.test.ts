import { describe, expect, it } from "vitest";
import {
  createReceiptDraftInput,
  goodsReceiptSchema,
  postReceiptInput,
  receiptDraftSchema,
  receivableOrderSchema,
} from "./receipts.js";

const ID = "77777777-7777-4777-a777-777777777781";
const draftLine = { purchaseOrderLineId: ID, qtyReceived: "2" };
const draft = { orderCode: "OC-1", code: "REC-1", lines: [draftLine] };
const post = { id: ID, fxRateToPyg: "7300" };

// El depósito carga y consulta la recepción sin ver precios: ninguno de sus DTO lleva claves de
// precio, costo, gasto, proveedor, moneda ni tipo de cambio (.claude/rules/contracts.md).
const WAREHOUSE_FORBIDDEN = [
  "price",
  "cost",
  "landed",
  "supplier",
  "margin",
  "fx",
  "freight",
  "customs",
  "currency",
  "amount",
];

interface Introspectable {
  readonly def: { readonly type: string; readonly element?: unknown };
  readonly shape?: Record<string, unknown>;
  readonly unwrap?: () => unknown;
}

function keysOf(schema: unknown, keys = new Set<string>()): Set<string> {
  const { def, shape, unwrap } = schema as Introspectable;
  if (def.type === "object") {
    for (const [key, value] of Object.entries(shape ?? {})) {
      keys.add(key);
      keysOf(value, keys);
    }
  } else if (def.type === "array") {
    keysOf(def.element, keys);
  } else if (def.type === "nullable" || def.type === "optional") {
    keysOf(unwrap!(), keys);
  }
  return keys;
}

describe("RN-REC-01 · DTO del depósito: sin precios", () => {
  it.each([
    ["receiptDraftSchema", receiptDraftSchema],
    ["receivableOrderSchema", receivableOrderSchema],
  ])(
    "%s no lleva ninguna clave de precio, costo, gasto, proveedor ni tipo de cambio",
    (_n, schema) => {
      const leaked = [...keysOf(schema)].filter((key) =>
        WAREHOUSE_FORBIDDEN.some((forbidden) => key.toLowerCase().includes(forbidden)),
      );

      expect(leaked).toEqual([]);
    },
  );

  it("el DTO administrativo sí los lleva: es otro esquema, no el mismo con opcionales", () => {
    const keys = keysOf(goodsReceiptSchema);

    expect(["unitPriceMinor", "allocatedFreightPyg", "fxRateToPyg", "freightMinor"]).toSatisfy(
      (wanted: string[]) => wanted.every((key) => keys.has(key)),
    );
  });
});

describe("docs/api-conventions.md §3 · contratos de recepciones", () => {
  it("el borrador rechaza atributos ajenos, precios, cantidades en cero y líneas vacías", () => {
    expect(createReceiptDraftInput.safeParse(draft).success).toBe(true);
    expect(createReceiptDraftInput.safeParse({ ...draft, status: "posted" }).success).toBe(false);
    expect(
      createReceiptDraftInput.safeParse({
        ...draft,
        lines: [{ ...draftLine, unitPriceMinor: "100" }],
      }).success,
    ).toBe(false);
    expect(
      createReceiptDraftInput.safeParse({ ...draft, lines: [{ ...draftLine, qtyReceived: "0" }] })
        .success,
    ).toBe(false);
    expect(createReceiptDraftInput.safeParse({ ...draft, lines: [] }).success).toBe(false);
  });

  it("los seriales son texto no vacío y la fecha de vencimiento una fecha", () => {
    const withSerials = (serialNumbers: unknown, expiryAt: unknown = "2030-01-31") =>
      createReceiptDraftInput.safeParse({
        ...draft,
        lines: [{ ...draftLine, serialNumbers, expiryAt }],
      }).success;

    expect(withSerials(["SN-1", "SN-2"])).toBe(true);
    expect(withSerials([""])).toBe(false);
    expect(withSerials([1])).toBe(false);
    expect(withSerials(["SN-1"], "31/01/2030")).toBe(false);
  });

  it("contabilizar exige el tipo de cambio real, como texto positivo de hasta 8 decimales", () => {
    expect(postReceiptInput.safeParse(post).success).toBe(true);
    expect(postReceiptInput.safeParse({ id: ID }).success).toBe(false);
    expect(postReceiptInput.safeParse({ ...post, fxRateToPyg: 7300 }).success).toBe(false);
    expect(postReceiptInput.safeParse({ ...post, fxRateToPyg: "0" }).success).toBe(false);
    expect(postReceiptInput.safeParse({ ...post, fxRateToPyg: "7300.123456789" }).success).toBe(
      false,
    );
  });

  it("los gastos viajan como texto entero y el método no admite by_volume ni otros", () => {
    expect(
      postReceiptInput.safeParse({
        ...post,
        freightMinor: "1500",
        customsMinor: "0",
        otherCostsMinor: "10",
        freightMethod: "by_unit",
      }).success,
    ).toBe(true);
    expect(postReceiptInput.safeParse({ ...post, freightMinor: 1500 }).success).toBe(false);
    expect(postReceiptInput.safeParse({ ...post, freightMinor: "-1" }).success).toBe(false);
    expect(
      postReceiptInput.safeParse({ ...post, freightMinor: "9223372036854775808" }).success,
    ).toBe(false);
    expect(postReceiptInput.safeParse({ ...post, freightMethod: "by_volume" }).success).toBe(false);
  });

  it("el reparto manual acepta solo línea y monto", () => {
    const manualExpenses = [{ lineId: ID, amountMinor: "100" }];

    expect(
      postReceiptInput.safeParse({ ...post, freightMethod: "manual", manualExpenses }).success,
    ).toBe(true);
    expect(
      postReceiptInput.safeParse({
        ...post,
        manualExpenses: [{ lineId: ID, amountMinor: "100", extra: 1 }],
      }).success,
    ).toBe(false);
  });
});
