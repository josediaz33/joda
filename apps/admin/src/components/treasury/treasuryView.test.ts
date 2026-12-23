import type { AccountDto, AccountMovementDto, MovementCategoryDto } from "@joda/contracts";
import { describe, expect, it } from "vitest";
import {
  capitalSummary,
  entryCategories,
  filterMovements,
  movementDescription,
  movementTotals,
  occurredAtFor,
  rangeInstants,
  referenceHref,
  rowAction,
  selectableCategories,
  treasuryErrorMessage,
} from "./treasuryView";

// WP-T06 · RN-TES-01…11: las cuentas que la pantalla arma a partir de lo que manda la API.

const account = (over: Partial<AccountDto>): AccountDto => ({
  id: "11111111-1111-4111-a111-111111111111",
  name: "Banco",
  type: "bank",
  currency: "PYG",
  isCashbox: false,
  chartAccountId: "22222222-2222-4222-a222-222222222222",
  chartAccountCode: null,
  chartAccountName: null,
  balanceMinor: "0",
  archivedAt: null,
  createdAt: "2026-12-01T12:00:00.000Z",
  ...over,
});

const movement = (over: Partial<AccountMovementDto>): AccountMovementDto => ({
  id: "33333333-3333-4333-a333-333333333333",
  accountId: "11111111-1111-4111-a111-111111111111",
  kind: "regular",
  direction: "out",
  currency: "PYG",
  amountMinor: "1000",
  balanceChangeMinor: "-1000",
  fxRateToPyg: "1",
  amountPyg: "1000",
  concept: "Luz",
  category: null,
  transferId: null,
  supplierPaymentId: null,
  paymentId: null,
  saleOrderId: null,
  purchaseOrderId: null,
  reference: null,
  cashSessionId: null,
  reversesMovementId: null,
  reversedByMovementId: null,
  occurredAt: "2026-12-02T12:00:00.000Z",
  createdAt: "2026-12-02T12:00:00.000Z",
  createdBy: "44444444-4444-4444-a444-444444444444",
  ...over,
});

const category = (over: Partial<MovementCategoryDto>): MovementCategoryDto => ({
  id: "55555555-5555-4555-a555-555555555555",
  name: "Servicios",
  direction: "out",
  code: "services",
  isProtected: false,
  isActive: true,
  ...over,
});

describe("RN-TES-03 · el capital no resta las deudas ni convierte los dólares (WP-T06)", () => {
  it("suma por moneda y naturaleza, sin las archivadas", () => {
    const summary = capitalSummary([
      account({ balanceMinor: "500000" }),
      account({ type: "cash", balanceMinor: "200000" }),
      account({ type: "bank", balanceMinor: "-50000" }),
      account({ type: "credit_card", balanceMinor: "300000" }),
      account({ currency: "USD", balanceMinor: "10000" }),
      account({ balanceMinor: "999999", archivedAt: "2026-12-01T12:00:00.000Z" }),
    ]);
    expect(summary).toEqual({
      availablePyg: "650000",
      debtPyg: "300000",
      usd: { available: "10000", debt: "0" },
    });
  });

  it("sin cuentas en dólares no muestra la línea en dólares", () => {
    expect(capitalSummary([account({ balanceMinor: "1" })]).usd).toBeNull();
  });
});

describe("RN-TES-08 · RN-TES-10 · qué categorías se eligen a mano", () => {
  const categories = [
    category({ id: "1", code: "services" }),
    category({ id: "2", code: "balance", direction: null }),
    category({ id: "3", code: "sale_refund" }),
    category({ id: "4", code: "deposit_refund" }),
    category({ id: "5", code: "personal_withdrawal" }),
    category({ id: "6", code: "services", isActive: false }),
    category({ id: "7", code: "deposit", direction: "in" }),
    category({ id: "8", code: "other_income", direction: "in" }),
    category({ id: "9", code: "personal_return", direction: "in" }),
  ];

  it("solo las activas del mismo sentido, sin las que escribe el sistema", () => {
    expect(selectableCategories(categories, "out").map((c) => c.id)).toEqual(["1", "5"]);
    expect(selectableCategories(categories, "in").map((c) => c.id)).toEqual(["8", "9"]);
  });

  it("el retiro y la devolución personal tienen su propia opción", () => {
    expect(entryCategories(categories, "expense").map((c) => c.id)).toEqual(["1"]);
    expect(entryCategories(categories, "withdrawal").map((c) => c.id)).toEqual(["5"]);
    expect(entryCategories(categories, "income").map((c) => c.id)).toEqual(["8"]);
    expect(entryCategories(categories, "return").map((c) => c.id)).toEqual(["9"]);
  });
});

describe("RN-TES-09 · el extracto y el diario: filtros, totales y transferencias", () => {
  const out = movement({ id: "a", amountMinor: "1000", amountPyg: "1000" });
  const inn = movement({ id: "b", direction: "in", amountMinor: "5000", amountPyg: "5000" });
  const legOut = movement({
    id: "c",
    kind: "transfer",
    transferId: "t",
    amountMinor: "700",
    amountPyg: "700",
  });
  const legIn = movement({
    id: "d",
    accountId: "99999999-9999-4999-a999-999999999999",
    kind: "transfer",
    direction: "in",
    transferId: "t",
    amountMinor: "700",
    amountPyg: "700",
    concept: "Depósito",
  });
  const all = [out, inn, legOut, legIn];

  it("con todas las cuentas las transferencias no suman ni entran en ingresos o egresos", () => {
    const rows = filterMovements(all, { accountId: "", type: "all", categoryId: "" });
    expect(movementTotals(rows, true)).toEqual({ income: "5000", expense: "1000", net: "4000" });
    expect(
      filterMovements(all, { accountId: "", type: "out", categoryId: "" }).map((m) => m.id),
    ).toEqual(["a"]);
  });

  it("con todas las cuentas un saldo inicial o un ajuste no es ingreso ni egreso", () => {
    const opening = movement({
      id: "f",
      kind: "opening_balance",
      category: { id: "s", name: "Saldos y ajustes", code: "balance" },
    });
    expect(movementTotals([opening], true)).toEqual({ income: "0", expense: "0", net: "0" });
    expect(movementTotals([opening], false).expense).toBe("1000");
    expect(filterMovements([opening], { accountId: "", type: "out", categoryId: "" })).toEqual([]);
  });

  it("con una cuenta, su transferencia cuenta como salida o entrada de esa cuenta", () => {
    const rows = filterMovements(all, { accountId: out.accountId, type: "all", categoryId: "" });
    expect(movementTotals(rows, false)).toEqual({ income: "5000", expense: "1700", net: "3300" });
  });

  it("un inverso resta del lado que corrige, sin inflar el otro", () => {
    const reversal = movement({
      id: "e",
      kind: "reversal",
      direction: "in",
      reversesMovementId: "a",
    });
    expect(movementTotals([out, reversal], true)).toEqual({ income: "0", expense: "0", net: "0" });
  });

  it("con el filtro de tipo, el inverso entra por el lado que corrige", () => {
    const reversal = movement({
      id: "e",
      kind: "reversal",
      direction: "in",
      reversesMovementId: "a",
    });
    for (const accountId of ["", out.accountId]) {
      const expenses = filterMovements([out, reversal], {
        accountId,
        type: "out",
        categoryId: "",
      });
      expect(expenses.map((m) => m.id)).toEqual(["e", "a"]);
      expect(movementTotals(expenses, accountId === "").expense).toBe("0");
      expect(filterMovements([out, reversal], { accountId, type: "in", categoryId: "" })).toEqual(
        [],
      );
    }
  });

  it("anular una transferencia: en la cuenta, cada inverso queda del lado de su pata", () => {
    const backOut = movement({
      id: "r1",
      kind: "reversal",
      direction: "in",
      transferId: "u",
      reversesMovementId: "c",
      amountMinor: "700",
    });
    const rows = filterMovements([legOut, backOut], {
      accountId: out.accountId,
      type: "out",
      categoryId: "",
    });
    expect(movementTotals(rows, false)).toEqual({ income: "0", expense: "0", net: "0" });
  });

  it("un inverso de algo anterior al período deja su total en negativo", () => {
    const reversal = movement({ direction: "in", reversesMovementId: "fuera" });
    expect(movementTotals([reversal], true)).toEqual({
      income: "0",
      expense: "-1000",
      net: "1000",
    });
  });

  it("una cuenta en dólares suma en dólares y el diario en guaraníes al cambio de cada movimiento", () => {
    const usd = movement({ currency: "USD", amountMinor: "1000", amountPyg: "73000" });
    expect(movementTotals([usd], false).expense).toBe("1000");
    expect(movementTotals([usd], true).expense).toBe("73000");
  });

  it("la pata de una transferencia nombra la otra cuenta", () => {
    const names = new Map([[legIn.accountId, "Banco Itaú"]]);
    expect(movementDescription(legOut, all, names)).toBe("Transferencia a Banco Itaú · Luz");
    const named = { ...legOut, concept: "Transferencia a Banco Itaú" };
    expect(movementDescription(named, all, names)).toBe("Transferencia a Banco Itaú");
  });
});

describe("RN-TES-02 · RN-TES-09 · RN-TES-11 · qué se puede anular desde la pantalla", () => {
  const owner = { reverse: true, transfer: true };

  it("una pata anula la transferencia entera; lo que nació de un cobro o un pago, no", () => {
    expect(rowAction(movement({ transferId: "t" }), owner)).toEqual({
      kind: "reverseTransfer",
      transferId: "t",
    });
    expect(rowAction(movement({ supplierPaymentId: "p" }), owner)).toMatchObject({ kind: "note" });
    expect(rowAction(movement({ paymentId: "p" }), owner)).toMatchObject({ kind: "note" });
  });

  it("un inverso o un anulado no se vuelve a anular, y un arqueo tampoco", () => {
    expect(rowAction(movement({ reversesMovementId: "x" }), owner)).toMatchObject({
      text: "Anulación",
    });
    expect(rowAction(movement({ reversedByMovementId: "x" }), owner)).toMatchObject({
      text: "Anulado",
    });
    expect(rowAction(movement({ kind: "cash_count" }), owner)).toBeNull();
  });

  it("sin permiso de dueño no se ofrece anular un movimiento", () => {
    expect(rowAction(movement({}), { reverse: false, transfer: true })).toBeNull();
    expect(rowAction(movement({}), owner)).toEqual({ kind: "reverse" });
  });
});

describe("api-conventions §3 y WP-T06 · fechas, comprobante y errores", () => {
  it("el rango incluye el día «hasta»", () => {
    expect(rangeInstants("2026-12-01", "2026-12-31")).toEqual({
      from: "2026-12-01T03:00:00.000Z",
      to: "2027-01-01T03:00:00.000Z",
    });
    expect(rangeInstants("", "")).toEqual({});
  });

  it("un año fuera de rango, como 9999-12-31, deja ese extremo abierto sin romper", () => {
    expect(rangeInstants("0002-01-01", "9999-12-31")).toEqual({});
  });

  it("hoy no manda fecha y un día anterior queda al mediodía de Asunción", () => {
    expect(occurredAtFor("2026-12-23", "2026-12-23")).toBeUndefined();
    expect(occurredAtFor("2026-12-20", "2026-12-23")).toBe("2026-12-20T15:00:00.000Z");
  });

  it("el comprobante solo es un enlace con http o https", () => {
    expect(referenceHref("https://factura.example/1")).toBe("https://factura.example/1");
    expect(referenceHref("javascript:alert(1)")).toBeNull();
    expect(referenceHref("data:text/html,x")).toBeNull();
    expect(referenceHref("FAC 001-001-123")).toBeNull();
  });

  it("un conflicto de negocio muestra el mensaje de la API y un corte dice que reintentar es seguro", () => {
    const conflict = Object.assign(new Error("La caja está cerrada."), {
      data: { appCode: "CONFLICT_CASH_SESSION_CLOSED" },
    });
    expect(treasuryErrorMessage(conflict, "No se pudo.")).toContain("La caja está cerrada.");
    expect(treasuryErrorMessage(new TypeError("Failed to fetch"), "No se pudo.")).toContain(
      "reintentá",
    );
    expect(treasuryErrorMessage(new TypeError("Failed to fetch"), "No se pudo.")).toContain(
      "revisá antes el extracto",
    );
  });
});
