import { describe, expect, it } from "vitest";
import { InvalidMoneyAmountError } from "../shared/errors.js";
import { Money } from "../shared/money.js";
import {
  checkFeeRate,
  collectionFee,
  DEFAULT_COLLECTION_FEE_BP,
  effectiveFeeRateBp,
  MAX_COLLECTION_FEE_BP,
  MAX_COLLECTION_PYG,
  planCollection,
  planCollectionRefund,
  type CollectionInput,
  type CollectionRefundInput,
} from "./collections.js";

const SESSION = "00000000-0000-4000-8000-0000000000aa";
const NOW = Date.parse("2026-12-15T15:00:00.000Z");

const bank = { currency: "PYG", isCashbox: false } as const;
const cashbox = { currency: "PYG", isCashbox: true } as const;

const collection = (overrides: Partial<CollectionInput> = {}): CollectionInput => ({
  amount: Money.pyg(1_000_000n),
  method: "card",
  provider: null,
  feeRateBp: 330,
  account: bank,
  openSessionId: null,
  capturedAtMs: null,
  nowMs: NOW,
  ...overrides,
});

describe("RN-COB-04 · la comisión es la tasa sobre el cobro, media unidad hacia arriba", () => {
  it("la tarjeta del v2 es 3,3 %: el neto de un millón es 967.000", () => {
    const plan = planCollection(collection());

    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.value.feeRateBp).toBe(330);
    expect(plan.value.fee.minor).toBe(33_000n);
    expect(plan.value.net.minor).toBe(967_000n);
  });

  it("redondea la mitad hacia arriba, como app.round_pyg", () => {
    // 3,3 % de 1.515 = 49,995 → 50; de 1.514 = 49,962 → 50; de 1.500 = 49,5 → 50; de 1.499 = 49,467 → 49.
    expect(collectionFee(Money.pyg(1_515n), 330).minor).toBe(50n);
    expect(collectionFee(Money.pyg(1_500n), 330).minor).toBe(50n);
    expect(collectionFee(Money.pyg(1_499n), 330).minor).toBe(49n);
    // 0,5 exacto sube: 1 % de 50 = 0,5 → 1; y por debajo de media unidad es cero.
    expect(collectionFee(Money.pyg(50n), 100).minor).toBe(1n);
    expect(collectionFee(Money.pyg(49n), 100).minor).toBe(0n);
  });

  it("no pierde exactitud en importes enormes (aritmética entera)", () => {
    expect(collectionFee(Money.pyg(MAX_COLLECTION_PYG), 1_000).minor).toBe(100_000_000_000_000n);
  });

  it("sin comisión (efectivo, transferencia) el neto es el cobro entero", () => {
    const plan = planCollection(
      collection({ method: "transfer_sipap", feeRateBp: 0, amount: Money.pyg(250_000n) }),
    );

    expect(plan.ok && [plan.value.fee.minor, plan.value.net.minor]).toEqual([0n, 250_000n]);
  });

  it("un importe que no es positivo o no es en guaraníes es un bug del llamador: excepción", () => {
    expect(() => collectionFee(Money.pyg(0n), 330)).toThrow(InvalidMoneyAmountError);
    expect(() => collectionFee(Money.of(100n, "USD"), 330)).toThrow(InvalidMoneyAmountError);
    expect(() => collectionFee(Money.pyg(100n), MAX_COLLECTION_FEE_BP + 1)).toThrow(
      InvalidMoneyAmountError,
    );
  });
});

describe("RN-COB-04 · la tasa vigente de un medio", () => {
  it("sin configurar rige la del v2: tarjeta 330, los demás medios 0", () => {
    expect(DEFAULT_COLLECTION_FEE_BP).toEqual({
      card: 330,
      transfer_sipap: 0,
      cash: 0,
      wallet: 0,
      other: 0,
    });
    expect(effectiveFeeRateBp("card", null)).toBe(330);
    expect(effectiveFeeRateBp("cash", null)).toBe(0);
  });

  it("la configurada gana, incluso un cero explícito en la tarjeta", () => {
    expect(effectiveFeeRateBp("card", 250)).toBe(250);
    expect(effectiveFeeRateBp("card", 0)).toBe(0);
  });

  it("entre 0 y el 10 %, en puntos básicos enteros", () => {
    expect(checkFeeRate(0)).toEqual({ ok: true, value: 0 });
    expect(checkFeeRate(MAX_COLLECTION_FEE_BP)).toEqual({ ok: true, value: 1_000 });
    for (const bad of [-1, 1_001, 3.3, Number.NaN]) {
      expect(checkFeeRate(bad)).toEqual({ ok: false, error: { code: "FEE_RATE_INVALID" } });
    }
  });
});

describe("RN-COB-01 · un cobro entra a una cuenta en guaraníes", () => {
  it("rechaza un importe o una cuenta que no son en guaraníes", () => {
    expect(planCollection(collection({ amount: Money.of(100n, "USD") }))).toEqual({
      ok: false,
      error: { code: "CURRENCY_NOT_PYG" },
    });
    expect(planCollection(collection({ account: { currency: "USD", isCashbox: false } }))).toEqual({
      ok: false,
      error: { code: "CURRENCY_NOT_PYG" },
    });
  });

  it("rechaza un importe que no es positivo o pasa el tope", () => {
    expect(planCollection(collection({ amount: Money.pyg(0n) }))).toEqual({
      ok: false,
      error: { code: "AMOUNT_NOT_POSITIVE" },
    });
    expect(planCollection(collection({ amount: Money.pyg(MAX_COLLECTION_PYG + 1n) }))).toEqual({
      ok: false,
      error: { code: "AMOUNT_TOO_LARGE" },
    });
  });

  it("rechaza una tasa fuera de rango", () => {
    expect(planCollection(collection({ feeRateBp: 1_001 }))).toEqual({
      ok: false,
      error: { code: "FEE_RATE_INVALID" },
    });
  });

  it("el QR es una tarjeta con proveedor; ningún otro medio lo lleva", () => {
    const qr = planCollection(collection({ provider: "qr" }));
    expect(qr.ok && [qr.value.method, qr.value.provider, qr.value.fee.minor]).toEqual([
      "card",
      "qr",
      33_000n,
    ]);
    expect(planCollection(collection({ method: "wallet", provider: "qr" }))).toEqual({
      ok: false,
      error: { code: "PROVIDER_NOT_ALLOWED" },
    });
  });
});

describe("RN-COB-02 · el efectivo va a la caja abierta; con la caja cerrada se rechaza", () => {
  it("efectivo en la caja con sesión abierta: lleva la sesión y ocurre ahora", () => {
    const plan = planCollection(
      collection({ method: "cash", feeRateBp: 0, account: cashbox, openSessionId: SESSION }),
    );

    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.value.sessionId).toBe(SESSION);
    expect(plan.value.capturedAtMs).toBe(NOW);
  });

  it("efectivo con la caja cerrada: se rechaza (decisión de José)", () => {
    expect(planCollection(collection({ method: "cash", feeRateBp: 0, account: cashbox }))).toEqual({
      ok: false,
      error: { code: "CASH_CLOSED" },
    });
  });

  it("el efectivo no entra a una cuenta que no es la caja, y la caja no recibe otro medio", () => {
    expect(
      planCollection(collection({ method: "cash", feeRateBp: 0, openSessionId: SESSION })),
    ).toEqual({ ok: false, error: { code: "CASH_ACCOUNT_MISMATCH" } });
    expect(planCollection(collection({ account: cashbox, openSessionId: SESSION }))).toEqual({
      ok: false,
      error: { code: "CASH_ACCOUNT_MISMATCH" },
    });
  });

  it("el efectivo ocurre en el momento: no admite otra fecha", () => {
    expect(
      planCollection(
        collection({
          method: "cash",
          feeRateBp: 0,
          account: cashbox,
          openSessionId: SESSION,
          capturedAtMs: NOW - 1,
        }),
      ),
    ).toEqual({ ok: false, error: { code: "CASH_DATE_NOT_ALLOWED" } });
  });
});

describe("RN-COB-03 · la fecha del cobro puede ser anterior, nunca futura", () => {
  it("un cobro en banco con fecha anterior la conserva; sin fecha, es ahora", () => {
    const past = planCollection(collection({ capturedAtMs: NOW - 86_400_000 }));
    expect(past.ok && past.value.capturedAtMs).toBe(NOW - 86_400_000);
    const same = planCollection(collection({ capturedAtMs: NOW }));
    expect(same.ok && same.value.capturedAtMs).toBe(NOW);
    const none = planCollection(collection());
    expect(none.ok && none.value.capturedAtMs).toBe(NOW);
    expect(none.ok && none.value.sessionId).toBeNull();
  });

  it("una fecha futura se rechaza", () => {
    expect(planCollection(collection({ capturedAtMs: NOW + 1 }))).toEqual({
      ok: false,
      error: { code: "DATE_IN_FUTURE" },
    });
  });
});

const refund = (overrides: Partial<CollectionRefundInput> = {}): CollectionRefundInput => ({
  collected: Money.pyg(1_000_000n),
  refunded: Money.pyg(0n),
  method: "card",
  amount: Money.pyg(400_000n),
  account: bank,
  openSessionId: null,
  ...overrides,
});

describe("RN-COB-07 · devolver dinero es un egreso, sin pasar de lo cobrado", () => {
  it("devuelve parte de lo cobrado desde una cuenta que no es la caja", () => {
    const plan = planCollectionRefund(refund());

    expect(plan).toEqual({ ok: true, value: { amount: Money.pyg(400_000n), sessionId: null } });
  });

  it("no supera lo cobrado menos lo ya devuelto", () => {
    const plan = planCollectionRefund(refund({ refunded: Money.pyg(700_000n) }));

    expect(plan).toEqual({
      ok: false,
      error: { code: "REFUND_EXCEEDS_COLLECTED", remaining: Money.pyg(300_000n) },
    });
    const exact = planCollectionRefund(
      refund({ refunded: Money.pyg(700_000n), amount: Money.pyg(300_000n) }),
    );
    expect(exact.ok).toBe(true);
  });

  it("un importe que no es positivo o no es en guaraníes se rechaza", () => {
    expect(planCollectionRefund(refund({ amount: Money.pyg(0n) }))).toEqual({
      ok: false,
      error: { code: "AMOUNT_NOT_POSITIVE" },
    });
    expect(planCollectionRefund(refund({ amount: Money.of(5n, "USD") }))).toEqual({
      ok: false,
      error: { code: "CURRENCY_NOT_PYG" },
    });
    expect(
      planCollectionRefund(refund({ account: { currency: "USD", isCashbox: false } })),
    ).toEqual({ ok: false, error: { code: "CURRENCY_NOT_PYG" } });
  });

  it("el efectivo se devuelve desde la caja abierta; con la caja cerrada se rechaza", () => {
    const open = planCollectionRefund(
      refund({ method: "cash", account: cashbox, openSessionId: SESSION }),
    );
    expect(open.ok && open.value.sessionId).toBe(SESSION);
    expect(planCollectionRefund(refund({ method: "cash", account: cashbox }))).toEqual({
      ok: false,
      error: { code: "CASH_CLOSED" },
    });
  });

  it("el efectivo no sale de otra cuenta, y un cobro de banco no sale de la caja", () => {
    expect(planCollectionRefund(refund({ method: "cash", openSessionId: SESSION }))).toEqual({
      ok: false,
      error: { code: "CASH_ACCOUNT_MISMATCH" },
    });
    expect(planCollectionRefund(refund({ account: cashbox, openSessionId: SESSION }))).toEqual({
      ok: false,
      error: { code: "CASH_ACCOUNT_MISMATCH" },
    });
  });
});
