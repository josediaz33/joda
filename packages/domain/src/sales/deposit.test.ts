import { describe, expect, it } from "vitest";
import { InvalidDepositInputError } from "../shared/errors.js";
import { Money } from "../shared/money.js";
import {
  applyDepositToOrder,
  DEPOSIT_LIABILITY_ACCOUNT_CODE,
  depositAccountingEvent,
  isDepositAwaitingManualReview,
  pendingOrderBalance,
  refundDeposit,
  remainingDepositLiability,
  unpostedReasonForRule,
  type Deposit,
} from "./deposit.js";

function makeDeposit(overrides: Partial<Deposit> = {}): Deposit {
  return {
    id: "deposit-1",
    amountPyg: Money.pyg(500_000n),
    appliedPyg: Money.pyg(0n),
    refundedPyg: Money.pyg(0n),
    expiresAt: null,
    ...overrides,
  };
}

describe("RN-SEN-01 · la seña es un pasivo, no un ingreso", () => {
  it("acredita la cuenta de pasivo 2.1.02.001 Señas de clientes", () => {
    expect(DEPOSIT_LIABILITY_ACCOUNT_CODE).toBe("2.1.02.001");
  });

  it("una seña recién recibida, sin aplicar ni devolver, tiene su monto íntegro como pasivo", () => {
    const deposit = makeDeposit({ amountPyg: Money.pyg(500_000n) });

    expect(remainingDepositLiability(deposit)).toEqual(Money.pyg(500_000n));
  });
});

describe("RN-SEN-02 · applied_pyg + refunded_pyg ≤ amount_pyg es un invariante", () => {
  it("aplicar menos del pasivo disponible reduce el pasivo restante exactamente en lo aplicado", () => {
    const deposit = makeDeposit({ amountPyg: Money.pyg(500_000n) });

    const result = applyDepositToOrder(deposit, "order-1", Money.pyg(200_000n));

    expect(result).toEqual({
      ok: true,
      value: {
        application: {
          depositId: "deposit-1",
          saleOrderId: "order-1",
          amountPyg: Money.pyg(200_000n),
        },
        remainingLiability: Money.pyg(300_000n),
      },
    });
  });

  it("aplicar más de lo que queda de pasivo — incluido lo ya devuelto — devuelve err() con DEPOSIT_LIMIT_EXCEEDED, sin lanzar", () => {
    const deposit = makeDeposit({
      amountPyg: Money.pyg(500_000n),
      appliedPyg: Money.pyg(300_000n),
      refundedPyg: Money.pyg(100_000n),
    });

    const result = applyDepositToOrder(deposit, "order-1", Money.pyg(150_000n));

    expect(result).toEqual({
      ok: false,
      error: {
        code: "DEPOSIT_LIMIT_EXCEEDED",
        amountPyg: Money.pyg(500_000n),
        appliedPyg: Money.pyg(300_000n),
        refundedPyg: Money.pyg(100_000n),
        requestedPyg: Money.pyg(150_000n),
      },
    });
  });

  it("el invariante se revalida siempre, incluso si applied_pyg + refunded_pyg del input ya está en el límite", () => {
    const deposit = makeDeposit({
      amountPyg: Money.pyg(500_000n),
      appliedPyg: Money.pyg(500_000n),
      refundedPyg: Money.pyg(0n),
    });

    const result = applyDepositToOrder(deposit, "order-1", Money.pyg(1n));

    expect(result.ok).toBe(false);
  });

  it("aplicar un monto no positivo es un bug del llamador: lanza InvalidDepositInputError", () => {
    const deposit = makeDeposit();

    expect(() => applyDepositToOrder(deposit, "order-1", Money.pyg(0n))).toThrow(
      InvalidDepositInputError,
    );
    expect(() => applyDepositToOrder(deposit, "order-1", Money.pyg(-1n))).toThrow(
      InvalidDepositInputError,
    );
  });
});

describe("RN-SEN-03 · aplicación parcial — cada aplicación es su propia fila", () => {
  it("ejemplo verificado de docs/domain-rules.md: seña de 500.000 aplicada íntegra a un pedido deja el pasivo en 0", () => {
    const deposit = makeDeposit({ amountPyg: Money.pyg(500_000n) });

    const result = applyDepositToOrder(deposit, "order-1", Money.pyg(500_000n));

    expect(result).toEqual({
      ok: true,
      value: {
        application: {
          depositId: "deposit-1",
          saleOrderId: "order-1",
          amountPyg: Money.pyg(500_000n),
        },
        remainingLiability: Money.pyg(0n),
      },
    });
  });

  it("no muta el deposit recibido: remainingDepositLiability del original sigue siendo el monto íntegro", () => {
    const deposit = makeDeposit({ amountPyg: Money.pyg(500_000n) });

    applyDepositToOrder(deposit, "order-1", Money.pyg(500_000n));

    expect(remainingDepositLiability(deposit)).toEqual(Money.pyg(500_000n));
  });
});

describe("RN-SEN-04 · seña vencida con saldo sin aplicar no se cancela sola", () => {
  const now = new Date("2026-06-01T00:00:00.000Z");

  it("vencida y con saldo sin aplicar: queda marcada para revisión manual", () => {
    const deposit = makeDeposit({
      amountPyg: Money.pyg(500_000n),
      appliedPyg: Money.pyg(200_000n),
      expiresAt: new Date("2026-05-01T00:00:00.000Z"),
    });

    expect(isDepositAwaitingManualReview(deposit, now)).toBe(true);
  });

  it("vencida pero sin saldo pendiente (aplicada por completo): no queda para revisión", () => {
    const deposit = makeDeposit({
      amountPyg: Money.pyg(500_000n),
      appliedPyg: Money.pyg(500_000n),
      expiresAt: new Date("2026-05-01T00:00:00.000Z"),
    });

    expect(isDepositAwaitingManualReview(deposit, now)).toBe(false);
  });

  it("sin vencimiento (expiresAt null): nunca queda para revisión", () => {
    const deposit = makeDeposit({ expiresAt: null });

    expect(isDepositAwaitingManualReview(deposit, now)).toBe(false);
  });

  it("con saldo pendiente pero todavía no vencida: no queda para revisión", () => {
    const deposit = makeDeposit({
      amountPyg: Money.pyg(500_000n),
      appliedPyg: Money.pyg(200_000n),
      expiresAt: new Date("2026-12-01T00:00:00.000Z"),
    });

    expect(isDepositAwaitingManualReview(deposit, now)).toBe(false);
  });
});

describe("RN-SEN-03 · un pedido recibe señas hasta su total, no más", () => {
  it("lo que le falta cubrir al pedido es su total menos lo ya aplicado", () => {
    expect(pendingOrderBalance(Money.pyg(800_000n), Money.pyg(500_000n))).toEqual(
      Money.pyg(300_000n),
    );
  });

  it("un pedido que ya recibió más que su total (datos viejos) no tiene saldo negativo: tiene cero", () => {
    expect(pendingOrderBalance(Money.pyg(800_000n), Money.pyg(900_000n))).toEqual(Money.pyg(0n));
  });

  it("aplicar más que lo que le falta al pedido devuelve ORDER_BALANCE_EXCEEDED, sin lanzar", () => {
    const deposit = makeDeposit({ amountPyg: Money.pyg(500_000n) });

    const result = applyDepositToOrder(
      deposit,
      "order-1",
      Money.pyg(400_000n),
      Money.pyg(300_000n),
    );

    expect(result).toEqual({
      ok: false,
      error: {
        code: "ORDER_BALANCE_EXCEEDED",
        pendingPyg: Money.pyg(300_000n),
        requestedPyg: Money.pyg(400_000n),
      },
    });
  });

  it("aplicar exactamente lo que le falta al pedido es válido y deja el pasivo restante de la seña", () => {
    const deposit = makeDeposit({ amountPyg: Money.pyg(500_000n) });

    const result = applyDepositToOrder(
      deposit,
      "order-1",
      Money.pyg(300_000n),
      Money.pyg(300_000n),
    );

    expect(result.ok && result.value.remainingLiability).toEqual(Money.pyg(200_000n));
  });

  it("la seña que no alcanza se rechaza por su límite aunque el pedido tenga lugar", () => {
    const deposit = makeDeposit({ amountPyg: Money.pyg(100_000n) });

    const result = applyDepositToOrder(
      deposit,
      "order-1",
      Money.pyg(200_000n),
      Money.pyg(800_000n),
    );

    expect(!result.ok && result.error.code).toBe("DEPOSIT_LIMIT_EXCEEDED");
  });
});

describe("RF-VTA-08 · devolver una seña no supera lo recibido", () => {
  it("devolver parte del pasivo sube lo devuelto y deja el resto como pasivo", () => {
    const deposit = makeDeposit({
      amountPyg: Money.pyg(500_000n),
      appliedPyg: Money.pyg(100_000n),
    });

    const result = refundDeposit(deposit, Money.pyg(150_000n));

    expect(result).toEqual({
      ok: true,
      value: {
        refund: { depositId: "deposit-1", amountPyg: Money.pyg(150_000n) },
        remainingLiability: Money.pyg(250_000n),
      },
    });
  });

  it("devolver todo el pasivo restante es válido y lo agota", () => {
    const deposit = makeDeposit({
      amountPyg: Money.pyg(500_000n),
      appliedPyg: Money.pyg(200_000n),
      refundedPyg: Money.pyg(100_000n),
    });

    const result = refundDeposit(deposit, Money.pyg(200_000n));

    expect(result.ok && result.value.remainingLiability).toEqual(Money.pyg(0n));
  });

  it("devolver más que el pasivo restante — lo aplicado ya es de una venta — devuelve err(), sin lanzar", () => {
    const deposit = makeDeposit({
      amountPyg: Money.pyg(500_000n),
      appliedPyg: Money.pyg(300_000n),
    });

    const result = refundDeposit(deposit, Money.pyg(300_000n));

    expect(result).toEqual({
      ok: false,
      error: {
        code: "DEPOSIT_REFUND_EXCEEDS_AVAILABLE",
        availablePyg: Money.pyg(200_000n),
        requestedPyg: Money.pyg(300_000n),
      },
    });
  });

  it.each([0n, -1n])("un importe de %s es un error de programación y lanza", (minor) => {
    expect(() => refundDeposit(makeDeposit(), Money.pyg(minor))).toThrow(InvalidDepositInputError);
  });
});

describe("RN-SEN-01, RN-CTB-04, RN-CTB-05 · la seña genera hechos contables, no asientos", () => {
  const deposit = { id: "deposit-1", customerId: "customer-1" };

  it("una seña recibida es un evento de la regla deposit.received, con el importe como string", () => {
    expect(depositAccountingEvent("deposit.received", deposit, Money.pyg(500_000n), null)).toEqual({
      eventCode: "deposit.received",
      sourceType: "customer_deposit",
      sourceId: "deposit-1",
      payload: {
        amount_pyg: "500000",
        deposit_id: "deposit-1",
        customer_id: "customer-1",
        sale_order_id: null,
      },
    });
  });

  it("una aplicación lleva el pedido al que se aplicó", () => {
    const event = depositAccountingEvent(
      "deposit.applied",
      deposit,
      Money.pyg(300_000n),
      "order-1",
    );

    expect(event.eventCode).toBe("deposit.applied");
    expect(event.payload.sale_order_id).toBe("order-1");
  });

  it.each([0n, -5n])("un evento con importe %s es un error de programación y lanza", (minor) => {
    expect(() =>
      depositAccountingEvent("deposit.refunded", deposit, Money.pyg(minor), null),
    ).toThrow(InvalidDepositInputError);
  });

  it("sin regla: rule_missing; con la regla apagada: rule_disabled; encendida pero sin motor: error", () => {
    expect(unpostedReasonForRule(null)).toBe("rule_missing");
    expect(unpostedReasonForRule({ isEnabled: false })).toBe("rule_disabled");
    expect(unpostedReasonForRule({ isEnabled: true })).toBe("error");
  });
});
