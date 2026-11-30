import { describe, expect, it } from "vitest";
import {
  applyCustomerDepositInput,
  createCustomerDepositInput,
  customerDepositApplicationSchema,
  customerDepositSchema,
  listCustomerDepositsInput,
  refundCustomerDepositInput,
  unlinkCustomerDepositInput,
} from "./deposits.js";

const CUSTOMER = "55555555-5555-4555-a555-555555555581";
const ORDER = "66666666-6666-4666-a666-666666666681";
const DEPOSIT = "77777777-7777-4777-a777-777777777781";

describe("RF-VTA-07 · registrar una seña: contrato de entrada", () => {
  const input = { customerId: CUSTOMER, amountPyg: "500000" };

  it("acepta una seña mínima y una con pedido, vencimiento y notas", () => {
    expect(createCustomerDepositInput.safeParse(input).success).toBe(true);
    expect(
      createCustomerDepositInput.safeParse({
        ...input,
        saleOrderId: ORDER,
        expiresAt: "2026-12-31",
        notes: "Seña por el Sauvage",
      }).success,
    ).toBe(true);
  });

  it("exige cliente: una seña sin cliente no se puede aplicar a nadie", () => {
    expect(createCustomerDepositInput.safeParse({ amountPyg: "500000" }).success).toBe(false);
  });

  it("rechaza atributos ajenos: lo aplicado, lo devuelto y quién la registró no los fija el cliente", () => {
    for (const extra of [
      { appliedPyg: "1" },
      { refundedPyg: "1" },
      { createdBy: CUSTOMER },
      { tenantId: CUSTOMER },
      { currency: "USD" },
      { fxRateToPyg: "7300" },
    ]) {
      expect(createCustomerDepositInput.safeParse({ ...input, ...extra }).success).toBe(false);
    }
  });

  it("el importe viaja como string de enteros positivos: ni cero, ni negativo, ni decimal, ni number", () => {
    for (const amountPyg of ["0", "-1", "1500.5", "0500000", "1000000000000000", 500000]) {
      expect(createCustomerDepositInput.safeParse({ ...input, amountPyg }).success).toBe(false);
    }
    expect(createCustomerDepositInput.safeParse({ ...input, amountPyg: "1" }).success).toBe(true);
  });

  it("el vencimiento es una fecha sin hora", () => {
    expect(
      createCustomerDepositInput.safeParse({ ...input, expiresAt: "31/12/2026" }).success,
    ).toBe(false);
    expect(
      createCustomerDepositInput.safeParse({ ...input, expiresAt: "2026-12-31T00:00:00Z" }).success,
    ).toBe(false);
  });
});

describe("RF-VTA-08 · aplicar y devolver: contrato de entrada", () => {
  it("aplicar lleva seña, pedido e importe positivo, y nada más", () => {
    const input = { depositId: DEPOSIT, saleOrderId: ORDER, amountPyg: "300000" };
    expect(applyCustomerDepositInput.safeParse(input).success).toBe(true);
    expect(applyCustomerDepositInput.safeParse({ ...input, amountPyg: "0" }).success).toBe(false);
    expect(applyCustomerDepositInput.safeParse({ ...input, customerId: CUSTOMER }).success).toBe(
      false,
    );
    expect(
      applyCustomerDepositInput.safeParse({ depositId: DEPOSIT, amountPyg: "1" }).success,
    ).toBe(false);
  });

  it("devolver exige un motivo: una devolución de dinero sin motivo no se puede auditar", () => {
    const input = { depositId: DEPOSIT, amountPyg: "100000", reason: "El cliente desistió" };
    expect(refundCustomerDepositInput.safeParse(input).success).toBe(true);
    expect(
      refundCustomerDepositInput.safeParse({ depositId: DEPOSIT, amountPyg: "100000" }).success,
    ).toBe(false);
    expect(refundCustomerDepositInput.safeParse({ ...input, reason: "   " }).success).toBe(false);
    expect(refundCustomerDepositInput.safeParse({ ...input, amountPyg: "-5" }).success).toBe(false);
  });

  it("desvincular y listar rechazan atributos ajenos", () => {
    expect(unlinkCustomerDepositInput.safeParse({ id: DEPOSIT }).success).toBe(true);
    expect(unlinkCustomerDepositInput.safeParse({ id: DEPOSIT, saleOrderId: ORDER }).success).toBe(
      false,
    );
    expect(listCustomerDepositsInput.safeParse({ customerId: CUSTOMER }).success).toBe(true);
    expect(listCustomerDepositsInput.safeParse({ customerId: CUSTOMER, x: 1 }).success).toBe(false);
  });
});

// Una seña no tiene costos ni proveedores, pero el contrato lo declara: si algún día el DTO
// crece con una clave de costo, este test lo grita (`.claude/rules/contracts.md`).
describe("docs/api-conventions.md §7 · la seña administrativa no trae costos, proveedores ni márgenes", () => {
  const FORBIDDEN = ["cogs", "cost", "landed", "supplier", "margin", "fxrate"];
  const keysOf = (shape: Record<string, unknown>) =>
    Object.keys(shape).map((key) => key.toLowerCase().replaceAll("_", ""));

  it.each([
    ["customerDepositSchema", customerDepositSchema.shape],
    ["customerDepositApplicationSchema", customerDepositApplicationSchema.shape],
  ])("%s no tiene ninguna clave prohibida", (_name, shape) => {
    expect(keysOf(shape).filter((key) => FORBIDDEN.some((word) => key.includes(word)))).toEqual([]);
  });

  it("rechaza atributos ajenos en la respuesta (.strict())", () => {
    const deposit = {
      id: DEPOSIT,
      customerId: CUSTOMER,
      saleOrderId: null,
      amountPyg: "500000",
      appliedPyg: "0",
      refundedPyg: "0",
      availablePyg: "500000",
      expiresAt: null,
      notes: null,
      createdAt: "2026-11-30T12:00:00.000Z",
      createdBy: null,
      applications: [],
    };
    expect(customerDepositSchema.safeParse(deposit).success).toBe(true);
    expect(customerDepositSchema.safeParse({ ...deposit, cogsPyg: "1" }).success).toBe(false);
  });
});
