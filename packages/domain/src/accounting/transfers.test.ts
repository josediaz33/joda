import { describe, expect, it } from "vitest";
import { Money } from "../shared/money.js";
import type { AccountState, RecordedMovement } from "./accounts.js";
import {
  planTransfer,
  planTransferReversal,
  resolveTransferDate,
  type RecordedLeg,
  type TransferAccount,
} from "./transfers.js";

const A = "00000000-0000-4000-8000-00000000000a";
const B = "00000000-0000-4000-8000-00000000000b";

const state = (overrides: Partial<AccountState> = {}): AccountState => ({
  type: "bank",
  isCashbox: false,
  archived: false,
  balance: Money.pyg(1_000_000n),
  ...overrides,
});
const account = (id: string, overrides: Partial<AccountState> = {}): TransferAccount => ({
  id,
  state: state(overrides),
});
const usd = (balance: bigint, overrides: Partial<AccountState> = {}) =>
  state({ balance: Money.of(balance, "USD"), ...overrides });

describe("RN-TES-09 · una transferencia son dos patas que mueven lo mismo", () => {
  it("entre cuentas en guaraníes: salida del origen, entrada al destino, sin cambio", () => {
    const plan = planTransfer({
      from: account(B),
      to: account(A),
      amountMinor: 300_000n,
      fxRateToPyg: null,
      openSessionId: null,
    });

    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    // En orden ascendente de cuenta: A (la entrada) primero, aunque B sea el origen.
    expect(plan.value.legs.map((leg) => [leg.accountId, leg.direction, leg.amount.minor])).toEqual([
      [A, "in", 300_000n],
      [B, "out", 300_000n],
    ]);
    expect(plan.value.legs.map((leg) => [leg.fxRateToPyg, leg.amountPyg.minor])).toEqual([
      ["1", 300_000n],
      ["1", 300_000n],
    ]);
  });

  it("pagar una tarjeta es una entrada en el pasivo, con el mismo importe", () => {
    const plan = planTransfer({
      from: account(A),
      to: account(B, { type: "credit_card", balance: Money.pyg(500_000n) }),
      amountMinor: 200_000n,
      fxRateToPyg: null,
      openSessionId: null,
    });

    expect(plan.ok && plan.value.legs.map((leg) => leg.direction)).toEqual(["out", "in"]);
  });

  it("una cuenta que no es la caja puede quedar en rojo; la caja no", () => {
    const overdraft = planTransfer({
      from: account(A, { balance: Money.pyg(100n) }),
      to: account(B),
      amountMinor: 900n,
      fxRateToPyg: null,
      openSessionId: null,
    });
    const cash = planTransfer({
      from: account(A, { type: "cash", isCashbox: true, balance: Money.pyg(100n) }),
      to: account(B),
      amountMinor: 900n,
      fxRateToPyg: null,
      openSessionId: "session-1",
    });

    expect(overdraft.ok).toBe(true);
    expect(cash).toMatchObject({ ok: false, error: { code: "INSUFFICIENT_FUNDS" } });
  });

  it("origen igual a destino, o una cuenta archivada, se rechazan", () => {
    const same = planTransfer({
      from: account(A),
      to: account(A.toUpperCase()),
      amountMinor: 1n,
      fxRateToPyg: null,
      openSessionId: null,
    });
    const archived = planTransfer({
      from: account(A),
      to: account(B, { archived: true }),
      amountMinor: 1n,
      fxRateToPyg: null,
      openSessionId: null,
    });

    expect(same).toMatchObject({ ok: false, error: { code: "SAME_ACCOUNT" } });
    expect(archived).toMatchObject({ ok: false, error: { code: "ACCOUNT_ARCHIVED" } });
  });

  it("un importe que no es positivo es un bug del llamador", () => {
    expect(() =>
      planTransfer({
        from: account(A),
        to: account(B),
        amountMinor: 0n,
        fxRateToPyg: null,
        openSessionId: null,
      }),
    ).toThrow();
  });

  it("el cambio sobra entre guaraníes y falta cuando hay dólares", () => {
    const sobra = planTransfer({
      from: account(A),
      to: account(B),
      amountMinor: 1n,
      fxRateToPyg: "7300",
      openSessionId: null,
    });
    const falta = planTransfer({
      from: { id: A, state: usd(10_000n) },
      to: account(B),
      amountMinor: 1_000n,
      fxRateToPyg: null,
      openSessionId: null,
    });

    expect(sobra).toMatchObject({ ok: false, error: { code: "FX_RATE_NOT_ALLOWED" } });
    expect(falta).toMatchObject({ ok: false, error: { code: "FX_RATE_REQUIRED" } });
  });
});

describe("RN-TES-09 · entre monedas, el importe es el del dólar y los guaraníes salen de money.ts", () => {
  it("de dólares a guaraníes: 10,00 USD a 7.300 son 73.000 en las dos patas", () => {
    const plan = planTransfer({
      from: { id: B, state: usd(10_000n) },
      to: account(A),
      amountMinor: 1_000n,
      fxRateToPyg: "7300",
      openSessionId: null,
    });

    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    const [pyg, dollars] = plan.value.legs;
    expect([
      pyg.accountId,
      pyg.direction,
      pyg.amount.currency,
      pyg.amount.minor,
      pyg.fxRateToPyg,
    ]).toEqual([A, "in", "PYG", 73_000n, "1"]);
    expect([
      dollars.direction,
      dollars.amount.currency,
      dollars.amount.minor,
      dollars.fxRateToPyg,
    ]).toEqual(["out", "USD", 1_000n, "7300"]);
    expect(pyg.amountPyg.minor).toBe(dollars.amountPyg.minor);
  });

  it("de guaraníes a dólares: el importe sigue siendo el de la cuenta en dólares", () => {
    const plan = planTransfer({
      from: account(A),
      to: { id: B, state: usd(0n) },
      amountMinor: 1_000n,
      fxRateToPyg: "7300.5",
      openSessionId: null,
    });

    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(
      plan.value.legs.map((leg) => [leg.direction, leg.amount.currency, leg.amount.minor]),
    ).toEqual([
      ["out", "PYG", 73_005n],
      ["in", "USD", 1_000n],
    ]);
  });

  it("entre dos cuentas en dólares, las dos patas llevan el mismo cambio", () => {
    const plan = planTransfer({
      from: { id: A, state: usd(5_000n) },
      to: { id: B, state: usd(0n) },
      amountMinor: 2_500n,
      fxRateToPyg: "7300",
      openSessionId: null,
    });

    expect(
      plan.ok &&
        plan.value.legs.map((leg) => [leg.amount.minor, leg.fxRateToPyg, leg.amountPyg.minor]),
    ).toEqual([
      [2_500n, "7300", 182_500n],
      [2_500n, "7300", 182_500n],
    ]);
  });
});

describe("RN-TES-09 · el valor en guaraníes de una transferencia tiene tope", () => {
  it("un importe en dólares que con su cambio pasa el tope se rechaza, y el tope exacto pasa", () => {
    const usdAccount = { id: A, state: usd(0n) };
    const input = {
      from: usdAccount,
      to: account(B),
      fxRateToPyg: "10000",
      openSessionId: null,
    };

    // 10^13 centavos a 10.000 son exactamente 10^15 guaraníes (el tope).
    expect(planTransfer({ ...input, amountMinor: 10_000_000_000_000n }).ok).toBe(true);
    expect(planTransfer({ ...input, amountMinor: 10_000_000_000_001n })).toMatchObject({
      ok: false,
      error: { code: "AMOUNT_TOO_LARGE" },
    });
  });
});

describe("RN-TES-09 y RN-TES-05 · transferir desde o hacia la caja", () => {
  const cash = (balance: bigint) =>
    account(A, { type: "cash", isCashbox: true, balance: Money.pyg(balance) });

  it("sin sesión abierta se rechaza, en cualquier sentido", () => {
    const from = planTransfer({
      from: cash(1_000n),
      to: account(B),
      amountMinor: 1n,
      fxRateToPyg: null,
      openSessionId: null,
    });
    const to = planTransfer({
      from: account(B),
      to: cash(1_000n),
      amountMinor: 1n,
      fxRateToPyg: null,
      openSessionId: null,
    });

    expect(from).toMatchObject({ ok: false, error: { code: "CASH_CLOSED" } });
    expect(to).toMatchObject({ ok: false, error: { code: "CASH_CLOSED" } });
  });

  it("con la sesión abierta, solo la pata de la caja lleva la sesión", () => {
    const plan = planTransfer({
      from: cash(1_000n),
      to: account(B),
      amountMinor: 400n,
      fxRateToPyg: null,
      openSessionId: "s-1",
    });

    expect(plan.ok && plan.value.legs.map((leg) => [leg.accountId, leg.sessionId])).toEqual([
      [A, "s-1"],
      [B, null],
    ]);
  });
});

describe("RN-TES-09 · la fecha de la transferencia", () => {
  const nowMs = 1_000_000;

  it("sin elegir, es ahora; anterior vale (como en el v2); futura no", () => {
    expect(resolveTransferDate({ occurredAtMs: null, nowMs, touchesCashbox: false })).toEqual({
      ok: true,
      value: nowMs,
    });
    expect(resolveTransferDate({ occurredAtMs: 10, nowMs, touchesCashbox: false })).toEqual({
      ok: true,
      value: 10,
    });
    expect(resolveTransferDate({ occurredAtMs: nowMs + 1, nowMs, touchesCashbox: false })).toEqual({
      ok: false,
      error: { code: "DATE_IN_FUTURE" },
    });
  });

  it("la caja ocurre en el momento: no admite otra fecha", () => {
    expect(resolveTransferDate({ occurredAtMs: 10, nowMs, touchesCashbox: true })).toEqual({
      ok: false,
      error: { code: "CASH_DATE_NOT_ALLOWED" },
    });
    expect(resolveTransferDate({ occurredAtMs: null, nowMs, touchesCashbox: true })).toEqual({
      ok: true,
      value: nowMs,
    });
  });
});

describe("RN-TES-09 y RN-TES-02 · el inverso de una transferencia son las dos patas juntas", () => {
  const leg = (
    id: string,
    accountId: string,
    direction: "in" | "out",
    overrides: Partial<RecordedMovement> = {},
    accountState: AccountState = state(),
  ): RecordedLeg => ({
    id,
    account: { id: accountId, state: accountState },
    movement: {
      kind: "transfer",
      direction,
      amount: Money.pyg(300n),
      fxRateToPyg: "1",
      amountPyg: Money.pyg(300n),
      sessionId: null,
      reversed: false,
      ...overrides,
    },
  });

  it("cada pata espeja a la suya y salen en orden ascendente de cuenta", () => {
    const plan = planTransferReversal([leg("m-b", B, "out"), leg("m-a", A, "in")], null);

    expect(
      plan.ok && plan.value.legs.map((l) => [l.accountId, l.direction, l.reversesMovementId]),
    ).toEqual([
      [A, "out", "m-a"],
      [B, "in", "m-b"],
    ]);
  });

  it("una sola vez: si una pata ya se anuló, no se anula ninguna", () => {
    const plan = planTransferReversal(
      [leg("m-a", A, "in", { reversed: true }), leg("m-b", B, "out", { reversed: true })],
      null,
    );

    expect(plan).toMatchObject({ ok: false, error: { code: "MOVEMENT_ALREADY_REVERSED" } });
  });

  it("una pata de la caja se anula solo con su sesión abierta", () => {
    const cashState = state({ type: "cash", isCashbox: true, balance: Money.pyg(1_000n) });
    const legs: [RecordedLeg, RecordedLeg] = [
      leg("m-a", A, "out", { sessionId: "s-1" }, cashState),
      leg("m-b", B, "in"),
    ];

    expect(planTransferReversal(legs, null)).toMatchObject({
      ok: false,
      error: { code: "CASH_SESSION_CLOSED" },
    });
    expect(planTransferReversal(legs, "s-2")).toMatchObject({
      ok: false,
      error: { code: "CASH_SESSION_CLOSED" },
    });
    expect(planTransferReversal(legs, "s-1").ok).toBe(true);
  });

  it("anular lo que entró a la caja puede dejarla sin efectivo: se rechaza", () => {
    const cashState = state({ type: "cash", isCashbox: true, balance: Money.pyg(100n) });
    const plan = planTransferReversal(
      [leg("m-a", A, "in", { sessionId: "s-1" }, cashState), leg("m-b", B, "out")],
      "s-1",
    );

    expect(plan).toMatchObject({ ok: false, error: { code: "INSUFFICIENT_FUNDS" } });
  });
});
