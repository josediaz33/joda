import { describe, expect, it } from "vitest";
import { InvalidMoneyAmountError } from "../shared/errors.js";
import { Money } from "../shared/money.js";
import {
  checkCashMovement,
  closeCashSession,
  expectedCash,
  openCashSession,
  prepareCashMovement,
  zeroCashTotals,
  type CashTotals,
  type PreparedCashMovement,
} from "./cashbox.js";

const totals = (pyg: bigint, usdCents: bigint): CashTotals => ({
  PYG: Money.pyg(pyg),
  USD: Money.of(usdCents, "USD"),
});

const prepared = (movement: Parameters<typeof prepareCashMovement>[0]): PreparedCashMovement => {
  const result = prepareCashMovement(movement);
  if (!result.ok) throw new Error(`se esperaba un movimiento válido: ${result.error.code}`);
  return result.value;
};

describe("RN-CAJ-02 · prepareCashMovement: los cuatro campos del dinero", () => {
  it("en guaraníes, el tipo de cambio es 1 y el snapshot es el mismo importe", () => {
    expect(
      prepareCashMovement({
        direction: "in",
        currency: "PYG",
        amountMinor: 150_000n,
        fxRateToPyg: null,
      }),
    ).toEqual({
      ok: true,
      value: {
        direction: "in",
        amount: Money.pyg(150_000n),
        fxRateToPyg: "1",
        amountPyg: Money.pyg(150_000n),
      },
    });
  });

  it("en dólares, el snapshot en guaraníes se calcula una vez con el tipo de cambio (RN-DIN-04)", () => {
    expect(
      prepareCashMovement({
        direction: "out",
        currency: "USD",
        amountMinor: 19_000n,
        fxRateToPyg: "7300",
      }),
    ).toEqual({
      ok: true,
      value: {
        direction: "out",
        amount: Money.of(19_000n, "USD"),
        fxRateToPyg: "7300",
        amountPyg: Money.pyg(1_387_000n),
      },
    });
  });

  it("un movimiento en dólares sin tipo de cambio se rechaza", () => {
    expect(
      prepareCashMovement({
        direction: "in",
        currency: "USD",
        amountMinor: 100n,
        fxRateToPyg: null,
      }),
    ).toEqual({ ok: false, error: { code: "FX_RATE_REQUIRED" } });
  });

  it("un movimiento en guaraníes con tipo de cambio se rechaza", () => {
    expect(
      prepareCashMovement({
        direction: "in",
        currency: "PYG",
        amountMinor: 100n,
        fxRateToPyg: "1",
      }),
    ).toEqual({ ok: false, error: { code: "FX_RATE_NOT_ALLOWED" } });
  });

  it.each([0n, -1n])("un importe %s es un bug del llamador", (amountMinor) => {
    expect(() =>
      prepareCashMovement({ direction: "in", currency: "PYG", amountMinor, fxRateToPyg: null }),
    ).toThrow(InvalidMoneyAmountError);
  });
});

describe("RN-CAJ-03 · expectedCash: fondo + entradas − salidas, por moneda", () => {
  it("sin movimientos, el esperado es el fondo", () => {
    expect(expectedCash(totals(100_000n, 5_000n), [])).toEqual(totals(100_000n, 5_000n));
  });

  it("cada moneda se suma en la suya, sin convertir", () => {
    const movements = [
      { direction: "in" as const, amount: Money.pyg(50_000n) },
      { direction: "out" as const, amount: Money.pyg(30_000n) },
      { direction: "in" as const, amount: Money.of(2_500n, "USD") },
      { direction: "out" as const, amount: Money.of(1_000n, "USD") },
    ];
    expect(expectedCash(totals(100_000n, 5_000n), movements)).toEqual(totals(120_000n, 6_500n));
  });

  it("cero en las dos monedas para una caja vacía", () => {
    expect(expectedCash(zeroCashTotals(), [])).toEqual(totals(0n, 0n));
  });

  it("un fondo negativo es un bug del llamador", () => {
    expect(() => expectedCash(totals(-1n, 0n), [])).toThrow(InvalidMoneyAmountError);
  });

  it("un fondo con la moneda cambiada es un bug del llamador", () => {
    expect(() => expectedCash({ PYG: Money.pyg(0n), USD: Money.pyg(0n) }, [])).toThrow(
      InvalidMoneyAmountError,
    );
  });

  it("un movimiento en una moneda que la caja no maneja es un bug del llamador", () => {
    expect(() =>
      expectedCash(zeroCashTotals(), [{ direction: "in", amount: Money.of(100n, "BRL") }]),
    ).toThrow(InvalidMoneyAmountError);
  });
});

describe("RN-CAJ-03 · checkCashMovement: sesión abierta y sin dejar negativo el efectivo", () => {
  const expected = totals(100_000n, 0n);

  it("una entrada en una sesión abierta pasa", () => {
    const movement = prepared({
      direction: "in",
      currency: "USD",
      amountMinor: 100n,
      fxRateToPyg: "7300",
    });
    expect(checkCashMovement("open", expected, movement)).toEqual({ ok: true, value: undefined });
  });

  it("una salida por exactamente el efectivo de su moneda pasa", () => {
    const movement = prepared({
      direction: "out",
      currency: "PYG",
      amountMinor: 100_000n,
      fxRateToPyg: null,
    });
    expect(checkCashMovement("open", expected, movement)).toEqual({ ok: true, value: undefined });
  });

  it("una salida mayor que el efectivo de su moneda se rechaza, aunque sobren guaraníes", () => {
    const movement = prepared({
      direction: "out",
      currency: "USD",
      amountMinor: 1n,
      fxRateToPyg: "7300",
    });
    expect(checkCashMovement("open", expected, movement)).toEqual({
      ok: false,
      error: {
        code: "INSUFFICIENT_CASH",
        currency: "USD",
        available: Money.of(0n, "USD"),
        requested: Money.of(1n, "USD"),
      },
    });
  });

  it("una sesión cerrada no admite movimientos", () => {
    const movement = prepared({
      direction: "in",
      currency: "PYG",
      amountMinor: 1n,
      fxRateToPyg: null,
    });
    expect(checkCashMovement("closed", expected, movement)).toEqual({
      ok: false,
      error: { code: "CASH_SESSION_CLOSED" },
    });
  });
});

describe("RN-CAJ-04 · closeCashSession: el arqueo", () => {
  it("si lo contado coincide con lo esperado, cuadra sin nota", () => {
    expect(
      closeCashSession({
        status: "open",
        expected: totals(120_000n, 6_500n),
        counted: totals(120_000n, 6_500n),
        note: null,
        fxRateToPyg: null,
      }),
    ).toEqual({
      ok: true,
      value: {
        expected: totals(120_000n, 6_500n),
        counted: totals(120_000n, 6_500n),
        differences: totals(0n, 0n),
        balanced: true,
      },
    });
  });

  it("la diferencia es contado − esperado: faltante negativo, sobrante positivo", () => {
    expect(
      closeCashSession({
        status: "open",
        expected: totals(120_000n, 6_500n),
        counted: totals(110_000n, 7_000n),
        note: "Faltan 10.000 Gs.; sobran USD 5,00",
        fxRateToPyg: "7300",
      }),
    ).toEqual({
      ok: true,
      value: {
        expected: totals(120_000n, 6_500n),
        counted: totals(110_000n, 7_000n),
        differences: totals(-10_000n, 500n),
        balanced: false,
      },
    });
  });

  it.each([null, "", "   "])("un arqueo que no cuadra exige la nota (nota %j)", (note) => {
    expect(
      closeCashSession({
        status: "open",
        expected: totals(120_000n, 0n),
        counted: totals(120_000n, 1n),
        note,
        fxRateToPyg: null,
      }),
    ).toEqual({
      ok: false,
      error: { code: "CLOSING_NOTE_REQUIRED", differences: totals(0n, 1n) },
    });
  });

  it("una sesión cerrada no se vuelve a arquear", () => {
    expect(
      closeCashSession({
        status: "closed",
        expected: totals(0n, 0n),
        counted: totals(0n, 0n),
        note: null,
        fxRateToPyg: null,
      }),
    ).toEqual({ ok: false, error: { code: "CASH_SESSION_CLOSED" } });
  });

  it("lo contado negativo es un bug del llamador", () => {
    expect(() =>
      closeCashSession({
        status: "open",
        expected: totals(0n, 0n),
        counted: totals(0n, -1n),
        note: "x",
        fxRateToPyg: null,
      }),
    ).toThrow(InvalidMoneyAmountError);
  });
});

describe("RN-CAJ-01 · openCashSession: el fondo contra el efectivo de los libros", () => {
  const open = (opening: CashTotals, note: string | null, fxRateToPyg: string | null) =>
    openCashSession({ onBooks: totals(1_000n, 500n), opening, note, fxRateToPyg });

  it("el mismo fondo que dejó el arqueo no pide nota ni tipo de cambio", () => {
    expect(open(totals(1_000n, 500n), null, null)).toEqual({
      ok: true,
      value: { differences: totals(0n, 0n) },
    });
  });

  it.each([null, "", "   "])("un fondo distinto exige la nota (nota %j)", (note) => {
    expect(open(totals(900n, 500n), note, null)).toEqual({
      ok: false,
      error: { code: "OPENING_NOTE_REQUIRED", differences: totals(-100n, 0n) },
    });
  });

  it("una diferencia en dólares exige además el tipo de cambio", () => {
    expect(open(totals(1_000n, 600n), "Sobran dólares", null)).toMatchObject({
      error: { code: "FX_RATE_REQUIRED" },
    });
    expect(open(totals(1_000n, 600n), "Sobran dólares", "7300")).toMatchObject({ ok: true });
  });

  it("sin diferencia en dólares el tipo de cambio sobra", () => {
    expect(open(totals(900n, 500n), "Falta", "7300")).toMatchObject({
      error: { code: "FX_RATE_NOT_ALLOWED" },
    });
  });
});

describe("RN-CAJ-04 · el arqueo con diferencia en dólares", () => {
  const close = (counted: CashTotals, fxRateToPyg: string | null) =>
    closeCashSession({
      status: "open",
      expected: totals(0n, 500n),
      counted,
      note: "Diferencia",
      fxRateToPyg,
    });

  it("exige el tipo de cambio", () => {
    expect(close(totals(0n, 400n), null)).toMatchObject({ error: { code: "FX_RATE_REQUIRED" } });
    expect(close(totals(0n, 400n), "7300")).toMatchObject({ ok: true });
  });

  it("sin diferencia en dólares, el tipo de cambio sobra", () => {
    expect(close(totals(10n, 500n), "7300")).toMatchObject({
      error: { code: "FX_RATE_NOT_ALLOWED" },
    });
  });
});
