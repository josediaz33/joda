import { describe, expect, it } from "vitest";
import {
  createSupplierPaymentInput,
  orderPaymentsInput,
  orderPaymentsSchema,
  reverseSupplierPaymentInput,
  supplierPaymentSchema,
} from "./supplierPayments.js";

const ID = "11111111-1111-4111-a111-111111111111";
const OTHER = "22222222-2222-4222-a222-222222222222";

const payment = {
  id: ID,
  purchaseOrderId: OTHER,
  kind: "payment",
  reversesPaymentId: null,
  reversedByPaymentId: null,
  accountId: ID,
  currency: "USD",
  amountMinor: "10000",
  fxRateToPyg: "7300",
  amountPyg: "730000",
  reference: "REC-1",
  reason: null,
  occurredAt: "2026-12-15T12:00:00.000Z",
  createdAt: "2026-12-15T12:00:00.000Z",
  createdBy: ID,
  cashSessionId: null,
};

describe("RN-TES-11 · el DTO de un pago a proveedor es estricto y el dinero viaja como string", () => {
  it("acepta sus campos y rechaza uno de más o un importe numérico", () => {
    expect(supplierPaymentSchema.parse(payment)).toEqual(payment);
    expect(supplierPaymentSchema.safeParse({ ...payment, supplierName: "x" }).success).toBe(false);
    expect(supplierPaymentSchema.safeParse({ ...payment, amountPyg: 730000 }).success).toBe(false);
  });

  it("lo pagado y lo que falta de una orden llevan sus pagos y no llevan nada del proveedor", () => {
    const summary = {
      purchaseOrderId: OTHER,
      currency: "USD",
      orderStatus: "approved",
      dueMinor: "20500",
      paidMinor: "10000",
      remainingMinor: "10500",
      status: "partial",
      payable: true,
      payments: [payment],
    };

    expect(orderPaymentsSchema.parse(summary)).toEqual(summary);
    expect(orderPaymentsSchema.safeParse({ ...summary, supplierId: ID }).success).toBe(false);
    expect(orderPaymentsSchema.safeParse({ ...summary, status: "debt" }).success).toBe(false);
    expect(orderPaymentsSchema.safeParse({ ...summary, remainingMinor: 10500 }).success).toBe(
      false,
    );
  });
});

describe("RN-TES-11 · entradas de los pagos a proveedor", () => {
  const input = { purchaseOrderId: OTHER, accountId: ID, amountMinor: "10000" };

  it("acepta lo mínimo, con cambio, comprobante y fecha opcionales", () => {
    expect(createSupplierPaymentInput.parse(input)).toEqual(input);
    expect(
      createSupplierPaymentInput.parse({
        ...input,
        fxRateToPyg: "7300",
        reference: " REC-1 ",
        occurredAt: "2026-12-01T10:00:00.000Z",
      }),
    ).toMatchObject({ reference: "REC-1" });
  });

  it.each([
    ["claves de más", { ...input, categoryId: ID }],
    ["sin orden", { ...input, purchaseOrderId: undefined }],
    ["importe cero", { ...input, amountMinor: "0" }],
    ["importe negativo", { ...input, amountMinor: "-5" }],
    ["importe numérico", { ...input, amountMinor: 100 }],
    ["importe de más de 14 dígitos", { ...input, amountMinor: "123456789012345" }],
    ["cambio en cero", { ...input, fxRateToPyg: "0" }],
    ["comprobante vacío", { ...input, reference: "" }],
    ["fecha sin hora", { ...input, occurredAt: "2026-12-01" }],
  ])("rechaza %s", (_name, body) => {
    expect(createSupplierPaymentInput.safeParse(body).success).toBe(false);
  });

  it("anular pide el pago y el motivo; ver una orden, solo su id", () => {
    expect(reverseSupplierPaymentInput.safeParse({ paymentId: ID, reason: "Error" }).success).toBe(
      true,
    );
    expect(reverseSupplierPaymentInput.safeParse({ paymentId: ID }).success).toBe(false);
    expect(reverseSupplierPaymentInput.safeParse({ paymentId: ID, reason: " " }).success).toBe(
      false,
    );
    expect(orderPaymentsInput.safeParse({ purchaseOrderId: OTHER, extra: 1 }).success).toBe(false);
  });
});
