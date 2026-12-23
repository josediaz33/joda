import { describe, expect, it } from "vitest";
import { Money } from "../shared/money.js";
import type { AccountState, RecordedMovement } from "./accounts.js";
import {
  MAX_ENTRY_PYG,
  planEntry,
  planSupplierPayment,
  planSupplierPaymentReversal,
  summarizeOrderPayments,
  type OrderPaymentState,
} from "./entries.js";

const NOW = Date.UTC(2026, 11, 16, 12, 0, 0);
const SESSION = "00000000-0000-4000-8000-00000000000a";

const bank = (overrides: Partial<AccountState> = {}): AccountState => ({
  type: "bank",
  isCashbox: false,
  archived: false,
  balance: Money.pyg(1_000_000n),
  ...overrides,
});
const usdBank = (balance = 100_000n): AccountState => bank({ balance: Money.of(balance, "USD") });
const cashbox = (balance = 500_000n): AccountState =>
  bank({ type: "cash", isCashbox: true, balance: Money.pyg(balance) });

const entry = (overrides: Partial<Parameters<typeof planEntry>[0]> = {}) =>
  planEntry({
    account: bank(),
    direction: "out",
    amountMinor: 50_000n,
    fxRateToPyg: null,
    openSessionId: null,
    occurredAtMs: null,
    nowMs: NOW,
    ...overrides,
  });

describe("RN-TES-10 · un gasto o ingreso manual es un movimiento con los cuatro campos", () => {
  it("un gasto en guaraníes sale de la cuenta, de ahora, sin cambio", () => {
    const plan = entry();
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.value.movement.direction).toBe("out");
    expect(plan.value.movement.amount.minor).toBe(50_000n);
    expect(plan.value.movement.fxRateToPyg).toBe("1");
    expect(plan.value.movement.amountPyg.minor).toBe(50_000n);
    expect(plan.value.sessionId).toBeNull();
    expect(plan.value.occurredAtMs).toBe(NOW);
  });

  it("un ingreso manual entra a la cuenta", () => {
    const plan = entry({ direction: "in" });
    expect(plan.ok && plan.value.movement.direction).toBe("in");
  });

  it("en dólares pide el cambio y guarda el valor en guaraníes", () => {
    const sinCambio = entry({ account: usdBank() });
    expect(sinCambio).toEqual({ ok: false, error: { code: "FX_RATE_REQUIRED" } });
    const plan = entry({ account: usdBank(), amountMinor: 10_000n, fxRateToPyg: "7300" });
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.value.movement.amount.currency).toBe("USD");
    expect(plan.value.movement.amountPyg.minor).toBe(730_000n);
  });

  it("un cambio fuera de 1.000 a 1.000.000 es un error de tipeo y se rechaza", () => {
    const usd = (fxRateToPyg: string) =>
      entry({ account: usdBank(), amountMinor: 10_000n, fxRateToPyg });
    for (const fx of ["999.99999999", "1", "0.5", "1000000", "999999.9"]) {
      const plan = usd(fx);
      expect(plan.ok).toBe(fx === "999999.9");
      if (fx !== "999999.9")
        expect(plan).toEqual({ ok: false, error: { code: "FX_RATE_OUT_OF_RANGE" } });
    }
    expect(usd("1000").ok).toBe(true);
  });

  it("en guaraníes no admite cambio", () => {
    expect(entry({ fxRateToPyg: "7300" })).toEqual({
      ok: false,
      error: { code: "FX_RATE_NOT_ALLOWED" },
    });
  });

  it("la fecha puede ser anterior y no futura", () => {
    const ayer = entry({ occurredAtMs: NOW - 86_400_000 });
    expect(ayer.ok && ayer.value.occurredAtMs).toBe(NOW - 86_400_000);
    expect(entry({ occurredAtMs: NOW + 1 })).toEqual({
      ok: false,
      error: { code: "DATE_IN_FUTURE" },
    });
  });

  it("una cuenta archivada no admite movimientos y el efectivo de la caja no queda negativo", () => {
    expect(entry({ account: bank({ archived: true }) })).toEqual({
      ok: false,
      error: { code: "ACCOUNT_ARCHIVED" },
    });
    const poco = entry({ account: cashbox(10_000n), openSessionId: SESSION });
    expect(poco.ok).toBe(false);
    expect(!poco.ok && poco.error.code).toBe("INSUFFICIENT_FUNDS");
    // Una cuenta común sí puede quedar en rojo (RN-TES-04).
    expect(entry({ account: bank({ balance: Money.pyg(1_000n) }) }).ok).toBe(true);
  });

  it("la caja pide sesión abierta, ocurre en el momento y toma la sesión", () => {
    expect(entry({ account: cashbox() })).toEqual({ ok: false, error: { code: "CASH_CLOSED" } });
    expect(entry({ account: cashbox(), openSessionId: SESSION, occurredAtMs: NOW - 1 })).toEqual({
      ok: false,
      error: { code: "CASH_DATE_NOT_ALLOWED" },
    });
    const plan = entry({ account: cashbox(), openSessionId: SESSION });
    expect(plan.ok && plan.value.sessionId).toBe(SESSION);
  });

  it("un valor en guaraníes por encima del tope se rechaza", () => {
    expect(entry({ amountMinor: MAX_ENTRY_PYG + 1n })).toEqual({
      ok: false,
      error: { code: "AMOUNT_TOO_LARGE" },
    });
    expect(entry({ amountMinor: MAX_ENTRY_PYG }).ok).toBe(true);
  });
});

describe("RN-TES-11 · cuánto se pagó y cuánto falta de una orden", () => {
  it("sin pagos, parcial, saldada y sin pasar de cero", () => {
    expect(summarizeOrderPayments(20_500n, 0n)).toEqual({
      dueMinor: 20_500n,
      paidMinor: 0n,
      remainingMinor: 20_500n,
      status: "unpaid",
    });
    expect(summarizeOrderPayments(20_500n, 10_000n)).toMatchObject({
      remainingMinor: 10_500n,
      status: "partial",
    });
    expect(summarizeOrderPayments(20_500n, 20_500n)).toMatchObject({
      remainingMinor: 0n,
      status: "paid",
    });
    // Si la deuda bajó por debajo de lo pagado, no queda un faltante negativo.
    expect(summarizeOrderPayments(1_000n, 2_000n)).toMatchObject({
      remainingMinor: 0n,
      status: "paid",
    });
  });
});

const order = (overrides: Partial<OrderPaymentState> = {}): OrderPaymentState => ({
  currency: "USD",
  status: "approved",
  dueMinor: 20_500n,
  paidMinor: 0n,
  ...overrides,
});
const pay = (overrides: Partial<Parameters<typeof planSupplierPayment>[0]> = {}) =>
  planSupplierPayment({
    order: order(),
    account: bank(),
    amountMinor: 10_000n,
    fxRateToPyg: "7300",
    openSessionId: null,
    occurredAtMs: null,
    nowMs: NOW,
    ...overrides,
  });

describe("RN-TES-11 · un pago a una orden de compra", () => {
  it("el cambio de una orden en dólares tiene que estar entre 1.000 y 1.000.000", () => {
    expect(pay({ fxRateToPyg: "999" })).toEqual({
      ok: false,
      error: { code: "FX_RATE_OUT_OF_RANGE" },
    });
    expect(pay({ fxRateToPyg: "1000000" })).toEqual({
      ok: false,
      error: { code: "FX_RATE_OUT_OF_RANGE" },
    });
    expect(pay({ fxRateToPyg: "1000" }).ok).toBe(true);
  });

  it("una orden en dólares pagada desde una cuenta en guaraníes guarda los cuatro campos en dólares y mueve el valor en guaraníes", () => {
    const plan = pay();
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.value.payment.amount).toEqual(Money.of(10_000n, "USD"));
    expect(plan.value.payment.fxRateToPyg).toBe("7300");
    expect(plan.value.payment.amountPyg.minor).toBe(730_000n);
    expect(plan.value.movement.amount).toEqual(Money.pyg(730_000n));
    expect(plan.value.movement.fxRateToPyg).toBe("1");
    expect(plan.value.movement.direction).toBe("out");
  });

  it("desde una cuenta en dólares el movimiento es el mismo importe y cambio", () => {
    const plan = pay({ account: usdBank() });
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.value.movement.amount).toEqual(Money.of(10_000n, "USD"));
    expect(plan.value.movement.fxRateToPyg).toBe("7300");
  });

  it("una orden en guaraníes se paga desde guaraníes, sin cambio; desde dólares, no", () => {
    const gs = order({ currency: "PYG", dueMinor: 500_000n });
    const ok = pay({ order: gs, amountMinor: 100_000n, fxRateToPyg: null });
    expect(ok.ok && ok.value.movement.amount).toEqual(Money.pyg(100_000n));
    expect(
      pay({ order: gs, amountMinor: 100_000n, fxRateToPyg: null, account: usdBank() }),
    ).toEqual({
      ok: false,
      error: { code: "ORDER_ACCOUNT_CURRENCY" },
    });
    expect(pay({ order: gs, amountMinor: 100_000n, fxRateToPyg: "7300" })).toEqual({
      ok: false,
      error: { code: "FX_RATE_NOT_ALLOWED" },
    });
  });

  it("una orden en dólares pide el cambio", () => {
    expect(pay({ fxRateToPyg: null })).toEqual({ ok: false, error: { code: "FX_RATE_REQUIRED" } });
  });

  it("solo una orden aprobada o posterior admite pagos", () => {
    for (const status of ["approved", "sent", "partially_received", "received"]) {
      expect(pay({ order: order({ status }) }).ok).toBe(true);
    }
    for (const status of ["draft", "pending_approval", "cancelled"]) {
      expect(pay({ order: order({ status }) })).toEqual({
        ok: false,
        error: { code: "ORDER_NOT_PAYABLE", status },
      });
    }
  });

  it("no se paga más de lo que falta: varios pagos y anticipos parciales sí, hasta saldar", () => {
    expect(pay({ amountMinor: 20_500n }).ok).toBe(true);
    const partial = order({ paidMinor: 10_000n });
    expect(pay({ order: partial, amountMinor: 10_500n }).ok).toBe(true);
    const over = pay({ order: partial, amountMinor: 10_501n });
    expect(over).toEqual({
      ok: false,
      error: { code: "EXCEEDS_REMAINING", remaining: Money.of(10_500n, "USD") },
    });
    expect(pay({ order: order({ paidMinor: 20_500n }), amountMinor: 1n }).ok).toBe(false);
  });

  it("el valor en guaraníes pasa el tope", () => {
    const grande = order({ dueMinor: MAX_ENTRY_PYG * 10n });
    expect(pay({ order: grande, amountMinor: MAX_ENTRY_PYG, fxRateToPyg: "7300" })).toEqual({
      ok: false,
      error: { code: "AMOUNT_TOO_LARGE" },
    });
  });

  it("la cuenta archivada, la caja cerrada y la fecha futura se rechazan como en un gasto", () => {
    expect(pay({ account: bank({ archived: true }) })).toEqual({
      ok: false,
      error: { code: "ACCOUNT_ARCHIVED" },
    });
    expect(pay({ account: cashbox() })).toEqual({ ok: false, error: { code: "CASH_CLOSED" } });
    expect(pay({ occurredAtMs: NOW + 1 })).toEqual({
      ok: false,
      error: { code: "DATE_IN_FUTURE" },
    });
    const caja = pay({ account: cashbox(1_000_000n), openSessionId: SESSION });
    expect(caja.ok && caja.value.sessionId).toBe(SESSION);
  });

  it("se puede pagar con una fecha anterior", () => {
    const plan = pay({ occurredAtMs: NOW - 5_000 });
    expect(plan.ok && plan.value.occurredAtMs).toBe(NOW - 5_000);
  });
});

const recordedMovement = (overrides: Partial<RecordedMovement> = {}): RecordedMovement => ({
  kind: "regular",
  direction: "out",
  amount: Money.pyg(730_000n),
  fxRateToPyg: "1",
  amountPyg: Money.pyg(730_000n),
  sessionId: null,
  reversed: false,
  ...overrides,
});
const recordedPayment = (kind: "payment" | "reversal" = "payment") => ({
  kind,
  amount: Money.of(10_000n, "USD"),
  fxRateToPyg: "7300",
  amountPyg: Money.pyg(730_000n),
});

describe("RN-TES-11 · anular un pago con su inverso", () => {
  it("espeja el pago y el movimiento, con sentido contrario", () => {
    const plan = planSupplierPaymentReversal({
      payment: recordedPayment(),
      movement: recordedMovement(),
      account: bank(),
      openSessionId: null,
    });
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.value.payment.amount).toEqual(Money.of(10_000n, "USD"));
    expect(plan.value.payment.fxRateToPyg).toBe("7300");
    expect(plan.value.payment.amountPyg.minor).toBe(730_000n);
    expect(plan.value.movement.direction).toBe("in");
    expect(plan.value.movement.amount.minor).toBe(730_000n);
  });

  it("un inverso no se anula, ni un pago ya anulado", () => {
    expect(
      planSupplierPaymentReversal({
        payment: recordedPayment("reversal"),
        movement: recordedMovement({ kind: "reversal", direction: "in" }),
        account: bank(),
        openSessionId: null,
      }),
    ).toEqual({ ok: false, error: { code: "MOVEMENT_NOT_REVERSIBLE", kind: "reversal" } });
    expect(
      planSupplierPaymentReversal({
        payment: recordedPayment(),
        movement: recordedMovement({ reversed: true }),
        account: bank(),
        openSessionId: null,
      }),
    ).toEqual({ ok: false, error: { code: "MOVEMENT_ALREADY_REVERSED" } });
  });

  it("un pago de la caja se anula con la caja abierta de ahora, aunque el pago sea de una sesión cerrada", () => {
    const base = {
      payment: recordedPayment(),
      movement: recordedMovement({ sessionId: SESSION }),
      account: cashbox(1_000_000n),
    };
    const OTHER = "00000000-0000-4000-8000-00000000000b";
    // Sin caja abierta se rechaza.
    expect(planSupplierPaymentReversal({ ...base, openSessionId: null })).toEqual({
      ok: false,
      error: { code: "CASH_CLOSED" },
    });
    // Con la misma sesión (sigue abierta) o con otra (la del pago ya cerró): entra en la abierta.
    const same = planSupplierPaymentReversal({ ...base, openSessionId: SESSION });
    expect(same.ok && same.value.sessionId).toBe(SESSION);
    const later = planSupplierPaymentReversal({ ...base, openSessionId: OTHER });
    expect(later.ok && later.value.sessionId).toBe(OTHER);
    expect(later.ok && later.value.movement.direction).toBe("in");
  });

  it("un pago fuera de la caja se anula sin sesión, haya o no una caja abierta", () => {
    for (const openSessionId of [null, SESSION]) {
      const plan = planSupplierPaymentReversal({
        payment: recordedPayment(),
        movement: recordedMovement(),
        account: bank(),
        openSessionId,
      });
      expect(plan.ok && plan.value.sessionId).toBeNull();
    }
  });

  it("una cuenta archivada no recibe el inverso: se reactiva primero", () => {
    expect(
      planSupplierPaymentReversal({
        payment: recordedPayment(),
        movement: recordedMovement(),
        account: bank({ archived: true }),
        openSessionId: null,
      }),
    ).toEqual({ ok: false, error: { code: "ACCOUNT_ARCHIVED" } });
  });
});
