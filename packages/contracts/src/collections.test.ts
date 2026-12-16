import { describe, expect, it } from "vitest";
import { createCustomerDepositInput, refundCustomerDepositInput } from "./deposits.js";
import {
  collectionFeeRateSchema,
  collectionPaymentInput,
  listCollectionFeeRatesOutput,
  MAX_COLLECTION_FEE_BP,
  setCollectionFeeRateInput,
} from "./collections.js";
import { confirmSaleOrderInput, refundSaleOrderInput } from "./sales.js";

const ID = "11111111-1111-4111-a111-111111111111";
const OTHER = "22222222-2222-4222-a222-222222222222";

describe("RN-COB-01 · el cobro dice dónde y cómo, nunca cuánto ni la comisión", () => {
  it("acepta la cuenta y el medio; el QR es una tarjeta con proveedor", () => {
    expect(collectionPaymentInput.safeParse({ accountId: ID, method: "cash" }).success).toBe(true);
    expect(
      collectionPaymentInput.safeParse({ accountId: ID, method: "card", provider: "qr" }).success,
    ).toBe(true);
    expect(
      collectionPaymentInput.safeParse({
        accountId: ID,
        method: "transfer_sipap",
        capturedAt: "2026-12-14T10:00:00.000Z",
      }).success,
    ).toBe(true);
  });

  it("rechaza un importe, una comisión, una seña aplicada como medio o una fecha mal formada", () => {
    const base = { accountId: ID, method: "card" };
    expect(collectionPaymentInput.safeParse({ ...base, amountPyg: "1000" }).success).toBe(false);
    expect(collectionPaymentInput.safeParse({ ...base, feeRateBp: 0 }).success).toBe(false);
    expect(collectionPaymentInput.safeParse({ ...base, feePyg: "0" }).success).toBe(false);
    expect(
      collectionPaymentInput.safeParse({ accountId: ID, method: "deposit_applied" }).success,
    ).toBe(false);
    expect(collectionPaymentInput.safeParse({ ...base, capturedAt: "ayer" }).success).toBe(false);
    expect(collectionPaymentInput.safeParse({ ...base, provider: "pos" }).success).toBe(false);
    expect(collectionPaymentInput.safeParse({ method: "cash" }).success).toBe(false);
  });
});

describe("RN-COB-01 · el cobro viaja dentro de confirmar, de la seña y de las devoluciones", () => {
  const payment = { accountId: ID, method: "cash" };

  it("confirmar acepta el cobro (opcional) y rechaza uno con claves de más", () => {
    expect(confirmSaleOrderInput.safeParse({ id: ID }).success).toBe(true);
    expect(confirmSaleOrderInput.safeParse({ id: ID, payment }).success).toBe(true);
    expect(
      confirmSaleOrderInput.safeParse({ id: ID, payment: { ...payment, amountPyg: "1" } }).success,
    ).toBe(false);
    expect(confirmSaleOrderInput.safeParse({ id: ID, amountPyg: "1" }).success).toBe(false);
  });

  it("la seña acepta el cobro (opcional)", () => {
    const base = { customerId: ID, amountPyg: "500000" };
    expect(createCustomerDepositInput.safeParse(base).success).toBe(true);
    expect(createCustomerDepositInput.safeParse({ ...base, payment }).success).toBe(true);
    expect(
      createCustomerDepositInput.safeParse({ ...base, payment: { method: "cash" } }).success,
    ).toBe(false);
  });

  it("devolver (pedido o seña) acepta una cuenta de salida, y solo una cuenta", () => {
    expect(refundSaleOrderInput.safeParse({ id: ID, reason: "x", accountId: OTHER }).success).toBe(
      true,
    );
    expect(refundSaleOrderInput.safeParse({ id: ID, reason: "x", accountId: "nada" }).success).toBe(
      false,
    );
    const deposit = { depositId: ID, amountPyg: "1000", reason: "x" };
    expect(refundCustomerDepositInput.safeParse({ ...deposit, accountId: OTHER }).success).toBe(
      true,
    );
    expect(refundCustomerDepositInput.safeParse({ ...deposit, method: "cash" }).success).toBe(
      false,
    );
  });
});

describe("RN-COB-04 · la comisión configurable es de 0 al 10 % en puntos básicos enteros", () => {
  it("acepta de 0 al tope y rechaza lo que sale del rango o no es entero", () => {
    for (const rateBp of [0, 330, MAX_COLLECTION_FEE_BP]) {
      expect(setCollectionFeeRateInput.safeParse({ method: "card", rateBp }).success).toBe(true);
    }
    for (const rateBp of [-1, MAX_COLLECTION_FEE_BP + 1, 3.3, "330"]) {
      expect(setCollectionFeeRateInput.safeParse({ method: "card", rateBp }).success).toBe(false);
    }
    expect(
      setCollectionFeeRateInput.safeParse({ method: "deposit_applied", rateBp: 0 }).success,
    ).toBe(false);
  });

  it("la lista dice la tasa vigente y si es la del v2, y es estricta", () => {
    const item = { method: "card", rateBp: 330, isDefault: true };
    expect(collectionFeeRateSchema.parse(item)).toEqual(item);
    expect(collectionFeeRateSchema.safeParse({ ...item, updatedBy: ID }).success).toBe(false);
    expect(listCollectionFeeRatesOutput.safeParse({ items: [item] }).success).toBe(true);
  });
});
