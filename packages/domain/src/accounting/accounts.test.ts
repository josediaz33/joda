import { describe, expect, it } from "vitest";
import { Money } from "../shared/money.js";
import {
  ACCOUNT_TYPES,
  balanceDelta,
  checkAccountMovement,
  checkArchive,
  checkManualChange,
  checkTypeChange,
  decreasingDirection,
  defaultChartAccountCode,
  increasingDirection,
  isLiabilityAccount,
  planReversal,
  type AccountState,
  type RecordedMovement,
} from "./accounts.js";

const pyg = (value: bigint) => Money.pyg(value);

const bank = (balance: bigint, overrides: Partial<AccountState> = {}): AccountState => ({
  type: "bank",
  isCashbox: false,
  archived: false,
  balance: pyg(balance),
  ...overrides,
});

const movement = (overrides: Partial<RecordedMovement> = {}): RecordedMovement => ({
  kind: "regular",
  direction: "in",
  amount: pyg(500n),
  fxRateToPyg: "1",
  amountPyg: pyg(500n),
  sessionId: null,
  reversed: false,
  ...overrides,
});

describe("RN-TES-03 · el signo del saldo: en tarjeta y deuda es lo que se debe", () => {
  it.each([
    ["cash", "in", 7n],
    ["cash", "out", -7n],
    ["bank", "in", 7n],
    ["bank", "out", -7n],
    ["wallet", "in", 7n],
    ["wallet", "out", -7n],
    ["other", "in", 7n],
    ["other", "out", -7n],
    ["credit_card", "in", -7n],
    ["credit_card", "out", 7n],
    ["debt", "in", -7n],
    ["debt", "out", 7n],
  ] as const)("%s · %s cambia el saldo en %s", (type, direction, delta) => {
    expect(balanceDelta(type, direction, pyg(7n))).toEqual(pyg(delta));
  });

  it("son pasivo la tarjeta y la deuda, y nada más", () => {
    expect(ACCOUNT_TYPES.filter(isLiabilityAccount)).toEqual(["credit_card", "debt"]);
  });

  it("subir y bajar el saldo de un activo es entrar y salir; en un pasivo, al revés", () => {
    expect([increasingDirection("bank"), decreasingDirection("bank")]).toEqual(["in", "out"]);
    expect([increasingDirection("debt"), decreasingDirection("debt")]).toEqual(["out", "in"]);
  });
});

describe("RN-TES-01 · cada tipo tiene su cuenta contable por defecto", () => {
  it.each([
    ["cash", "PYG", "1.1.01.001"],
    ["cash", "USD", "1.1.01.002"],
    ["bank", "PYG", "1.1.01.010"],
    ["wallet", "USD", "1.1.01.030"],
    ["other", "PYG", "1.1.01.040"],
    ["credit_card", "PYG", "2.1.04.001"],
    ["debt", "USD", "2.1.05.001"],
  ] as const)("%s en %s va a %s", (type, currency, code) => {
    expect(defaultChartAccountCode(type, currency)).toBe(code);
  });
});

describe("RN-TES-04 · la caja no queda negativa y una cuenta archivada no se mueve", () => {
  it("devuelve el saldo nuevo cuando alcanza, incluso hasta cero", () => {
    expect(checkAccountMovement(bank(100n), "out", pyg(100n))).toEqual({
      ok: true,
      value: pyg(0n),
    });
  });

  it("rechaza una salida de la caja mayor que el efectivo", () => {
    const cash = bank(100n, { type: "cash", isCashbox: true });
    expect(checkAccountMovement(cash, "out", pyg(101n))).toEqual({
      ok: false,
      error: { code: "INSUFFICIENT_FUNDS", balance: pyg(100n), requested: pyg(101n) },
    });
  });

  it("deja sobregirada una cuenta que no es la caja", () => {
    expect(checkAccountMovement(bank(100n), "out", pyg(101n))).toEqual({
      ok: true,
      value: pyg(-1n),
    });
  });

  it("en una deuda, pagar de más deja saldo a favor", () => {
    const debt = bank(100n, { type: "debt" });
    expect(checkAccountMovement(debt, "in", pyg(101n))).toEqual({ ok: true, value: pyg(-1n) });
    expect(checkAccountMovement(debt, "out", pyg(101n))).toEqual({ ok: true, value: pyg(201n) });
  });

  it("rechaza mover una cuenta archivada", () => {
    expect(checkAccountMovement(bank(100n, { archived: true }), "in", pyg(1n))).toMatchObject({
      error: { code: "ACCOUNT_ARCHIVED" },
    });
  });

  it("un importe que no es positivo es un bug del llamador", () => {
    expect(() => checkAccountMovement(bank(100n), "in", pyg(0n))).toThrow(/importe positivo/);
  });
});

describe("RN-TES-05 · el saldo de la caja no se ajusta a mano", () => {
  it("rechaza el ajuste de una cuenta de caja", () => {
    expect(checkManualChange(bank(0n, { type: "cash", isCashbox: true }))).toMatchObject({
      error: { code: "CASHBOX_ACCOUNT" },
    });
  });

  it("deja ajustar las demás", () => {
    expect(checkManualChange(bank(0n))).toEqual({ ok: true, value: undefined });
  });
});

describe("RN-TES-02 · corregir es el movimiento inverso, una sola vez", () => {
  it("espeja el importe y el cambio con el sentido contrario", () => {
    expect(planReversal(bank(500n), movement(), null)).toEqual({
      ok: true,
      value: { direction: "out", amount: pyg(500n), fxRateToPyg: "1", amountPyg: pyg(500n) },
    });
    expect(planReversal(bank(0n), movement({ direction: "out" }), null)).toMatchObject({
      value: { direction: "in" },
    });
  });

  it.each(["reversal", "cash_opening", "cash_count"] as const)(
    "no anula un movimiento de tipo %s",
    (kind) => {
      expect(planReversal(bank(500n), movement({ kind }), null)).toEqual({
        ok: false,
        error: { code: "MOVEMENT_NOT_REVERSIBLE", kind },
      });
    },
  );

  it("no anula dos veces", () => {
    expect(planReversal(bank(500n), movement({ reversed: true }), null)).toMatchObject({
      error: { code: "MOVEMENT_ALREADY_REVERSED" },
    });
  });

  it("anula un movimiento de caja solo con su sesión abierta", () => {
    const original = movement({ sessionId: "sesion-1" });
    expect(planReversal(bank(500n), original, "sesion-1")).toMatchObject({ ok: true });
    expect(planReversal(bank(500n), original, "sesion-2")).toMatchObject({
      error: { code: "CASH_SESSION_CLOSED" },
    });
    expect(planReversal(bank(500n), original, null)).toMatchObject({
      error: { code: "CASH_SESSION_CLOSED" },
    });
  });

  it("no anula una entrada de caja si el efectivo ya no alcanza", () => {
    const cash = bank(499n, { type: "cash", isCashbox: true });
    expect(planReversal(cash, movement({ sessionId: "sesion-1" }), "sesion-1")).toMatchObject({
      error: { code: "INSUFFICIENT_FUNDS" },
    });
  });
});

describe("RN-TES-07 · archivar sin borrar", () => {
  it("archiva una cuenta sin saldo", () => {
    expect(checkArchive(bank(0n))).toEqual({ ok: true, value: undefined });
  });

  it("rechaza archivar con saldo", () => {
    expect(checkArchive(bank(1n))).toEqual({
      ok: false,
      error: { code: "ACCOUNT_HAS_BALANCE", balance: pyg(1n) },
    });
  });

  it("rechaza archivar una cuenta de caja", () => {
    expect(checkArchive(bank(0n, { type: "cash", isCashbox: true }))).toMatchObject({
      error: { code: "CASHBOX_ACCOUNT" },
    });
  });
});

describe("RN-TES-07 · cambiar el tipo de una cuenta", () => {
  it.each(["bank", "cash", "wallet", "other"] as const)("de banco a %s se permite", (type) => {
    expect(checkTypeChange(bank(10n), type)).toEqual({ ok: true, value: undefined });
  });

  it.each(["credit_card", "debt"] as const)("de banco a %s se rechaza", (type) => {
    expect(checkTypeChange(bank(0n), type)).toEqual({
      ok: false,
      error: { code: "ACCOUNT_NATURE_CHANGE" },
    });
  });

  it("el tipo de una cuenta de la caja no se toca", () => {
    expect(checkTypeChange(bank(0n, { type: "cash", isCashbox: true }), "bank")).toEqual({
      ok: false,
      error: { code: "CASHBOX_ACCOUNT" },
    });
  });
});
