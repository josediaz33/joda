import { describe, expect, it } from "vitest";
import {
  createTransferInput,
  reverseTransferInput,
  transferByIdInput,
  transferSchema,
} from "./transfers.js";

const ID = "11111111-1111-4111-a111-111111111111";
const OTHER = "22222222-2222-4222-a222-222222222222";

const transfer = {
  id: ID,
  fromAccountId: ID,
  toAccountId: OTHER,
  fromAmountMinor: "1000",
  fromCurrency: "USD",
  toAmountMinor: "73000",
  toCurrency: "PYG",
  fxRateToPyg: "7300",
  amountPyg: "73000",
  concept: "Cambio",
  occurredAt: "2026-12-15T12:00:00.000Z",
  createdAt: "2026-12-15T12:00:00.000Z",
  createdBy: ID,
  cashSessionId: null,
  reversesTransferId: null,
  reversedByTransferId: null,
};

describe("RN-TES-09 · el DTO de una transferencia es estricto y el dinero viaja como string", () => {
  it("acepta sus campos y rechaza uno de más o un importe numérico", () => {
    expect(transferSchema.parse(transfer)).toEqual(transfer);
    expect(transferSchema.safeParse({ ...transfer, balanceMinor: "1" }).success).toBe(false);
    expect(transferSchema.safeParse({ ...transfer, amountPyg: 73000 }).success).toBe(false);
  });
});

describe("RN-TES-09 · entradas de las transferencias", () => {
  const input = { fromAccountId: ID, toAccountId: OTHER, amountMinor: "300000" };

  it("acepta lo mínimo, con fecha y concepto opcionales", () => {
    expect(createTransferInput.parse(input)).toEqual(input);
    expect(
      createTransferInput.parse({
        ...input,
        concept: "  Pago de tarjeta  ",
        occurredAt: "2026-12-01T10:00:00.000Z",
        fxRateToPyg: "7300.5",
      }),
    ).toMatchObject({ concept: "Pago de tarjeta" });
  });

  it.each([
    ["claves de más", { ...input, categoryId: ID }],
    ["importe cero", { ...input, amountMinor: "0" }],
    ["importe negativo", { ...input, amountMinor: "-5" }],
    ["importe decimal", { ...input, amountMinor: "10.5" }],
    ["importe de más de 14 dígitos", { ...input, amountMinor: "123456789012345" }],
    ["cambio en cero", { ...input, fxRateToPyg: "0" }],
    ["fecha sin hora", { ...input, occurredAt: "2026-12-01" }],
    ["concepto vacío", { ...input, concept: "   " }],
    ["cuenta que no es un id", { ...input, toAccountId: "banco" }],
  ])("rechaza %s", (_name, body) => {
    expect(createTransferInput.safeParse(body).success).toBe(false);
  });

  it("anular pide la transferencia y el motivo", () => {
    expect(
      reverseTransferInput.safeParse({ transferId: ID, reason: "Error de carga" }).success,
    ).toBe(true);
    expect(reverseTransferInput.safeParse({ transferId: ID }).success).toBe(false);
    expect(transferByIdInput.safeParse({ id: ID, extra: 1 }).success).toBe(false);
  });
});
