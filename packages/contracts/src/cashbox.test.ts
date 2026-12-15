import { describe, expect, it } from "vitest";
import {
  cashSessionSchema,
  cashSessionSummarySchema,
  closeCashSessionInput,
  currentCashSessionOutput,
  openCashSessionInput,
  recordCashMovementInput,
} from "./cashbox.js";

const SESSION = "11111111-1111-4111-a111-111111111122";
const USER = "22222222-2222-4222-a222-222222222222";
const MOVEMENT = "33333333-3333-4333-a333-333333333322";

describe("RN-CAJ-01 · abrir la caja: contrato de entrada", () => {
  it("acepta el fondo en guaraníes y en centavos de dólar, incluido cero", () => {
    expect(
      openCashSessionInput.safeParse({ openingPyg: "500000", openingUsdMinor: "0" }).success,
    ).toBe(true);
  });

  it("rechaza importes negativos, decimales, con ceros a la izquierda o como number", () => {
    for (const openingPyg of ["-1", "1.5", "0500", "1000000000000000", 500000]) {
      expect(openCashSessionInput.safeParse({ openingPyg, openingUsdMinor: "0" }).success).toBe(
        false,
      );
    }
  });

  it("rechaza atributos ajenos: quién abre y el estado no los fija el cliente", () => {
    for (const extra of [{ openedBy: USER }, { status: "closed" }, { tenantId: USER }]) {
      expect(
        openCashSessionInput.safeParse({ openingPyg: "0", openingUsdMinor: "0", ...extra }).success,
      ).toBe(false);
    }
  });
});

describe("RN-CAJ-02 · registrar un movimiento: contrato de entrada", () => {
  const input = {
    sessionId: SESSION,
    direction: "in",
    currency: "PYG",
    amountMinor: "150000",
    concept: "Venta de mostrador",
  };

  it("acepta guaraníes sin tipo de cambio y dólares con él", () => {
    expect(recordCashMovementInput.safeParse(input).success).toBe(true);
    expect(
      recordCashMovementInput.safeParse({
        ...input,
        currency: "USD",
        amountMinor: "19000",
        fxRateToPyg: "7300.5",
      }).success,
    ).toBe(true);
  });

  it("solo guaraníes y dólares, y solo entradas y salidas", () => {
    expect(recordCashMovementInput.safeParse({ ...input, currency: "BRL" }).success).toBe(false);
    expect(recordCashMovementInput.safeParse({ ...input, direction: "adjust" }).success).toBe(
      false,
    );
  });

  it("el importe es positivo; el tipo de cambio, un decimal positivo de hasta 8 decimales", () => {
    for (const amountMinor of ["0", "-1", "1.5"]) {
      expect(recordCashMovementInput.safeParse({ ...input, amountMinor }).success).toBe(false);
    }
    for (const fxRateToPyg of ["0", "0.000", "-7300", "7300.123456789", "abc"]) {
      expect(
        recordCashMovementInput.safeParse({ ...input, currency: "USD", fxRateToPyg }).success,
      ).toBe(false);
    }
  });

  it("ningún importe ni cambio que se acepte desborda el snapshot en guaraníes: 400, no 500 de la base", () => {
    // El máximo aceptado (14 dígitos × cambio de 6 enteros y 8 decimales / 100) cabe en un bigint.
    const maxAmount = "99999999999999";
    const maxFx = "999999.99999999";
    expect(
      recordCashMovementInput.safeParse({
        ...input,
        currency: "USD",
        amountMinor: maxAmount,
        fxRateToPyg: maxFx,
      }).success,
    ).toBe(true);
    expect((BigInt(maxAmount) * 999_999_99999999n) / 10n ** 10n).toBeLessThan(2n ** 63n);
    // Un paso más allá se rechaza al validar.
    expect(
      recordCashMovementInput.safeParse({ ...input, amountMinor: "100000000000000" }).success,
    ).toBe(false);
    expect(
      recordCashMovementInput.safeParse({
        ...input,
        currency: "USD",
        fxRateToPyg: "1000000",
      }).success,
    ).toBe(false);
  });

  it("el concepto es obligatorio y acotado", () => {
    for (const concept of ["", "   ", "x".repeat(201)]) {
      expect(recordCashMovementInput.safeParse({ ...input, concept }).success).toBe(false);
    }
  });

  it("rechaza atributos ajenos: el snapshot en guaraníes y el autor los calcula la API", () => {
    for (const extra of [{ amountPyg: "1" }, { createdBy: USER }, { tenantId: USER }]) {
      expect(recordCashMovementInput.safeParse({ ...input, ...extra }).success).toBe(false);
    }
  });
});

describe("RN-CAJ-04 · cerrar con el arqueo: contrato de entrada", () => {
  const input = { sessionId: SESSION, countedPyg: "500000", countedUsdMinor: "0" };

  it("acepta el arqueo con y sin nota", () => {
    expect(closeCashSessionInput.safeParse(input).success).toBe(true);
    expect(closeCashSessionInput.safeParse({ ...input, note: "Faltan 5.000" }).success).toBe(true);
  });

  it("rechaza que el cliente mande el esperado o la diferencia: los calcula la API", () => {
    for (const extra of [{ expectedPyg: "1" }, { differencePyg: "0" }, { closedBy: USER }]) {
      expect(closeCashSessionInput.safeParse({ ...input, ...extra }).success).toBe(false);
    }
  });

  it("una nota vacía o demasiado larga no es una nota", () => {
    for (const note of ["", "  ", "x".repeat(501)]) {
      expect(closeCashSessionInput.safeParse({ ...input, note }).success).toBe(false);
    }
  });
});

describe("RN-CAJ-03 · la sesión que devuelve la API", () => {
  const session = {
    id: SESSION,
    status: "open",
    openingPyg: "500000",
    openingUsdMinor: "0",
    openedAt: "2026-12-08T12:00:00.000Z",
    openedBy: USER,
    expectedPyg: "650000",
    expectedUsdMinor: "0",
    countedPyg: null,
    countedUsdMinor: null,
    differencePyg: null,
    differenceUsdMinor: null,
    closedAt: null,
    closedBy: null,
    closingNote: null,
    openingNote: null,
    openingFxRateToPyg: null,
    closingFxRateToPyg: null,
  };
  const movement = {
    id: MOVEMENT,
    direction: "in",
    currency: "PYG",
    amountMinor: "150000",
    fxRateToPyg: "1",
    amountPyg: "150000",
    concept: "Venta de mostrador",
    category: { id: MOVEMENT, name: "Otro ingreso", code: "other_income" },
    createdAt: "2026-12-08T13:00:00.000Z",
    createdBy: USER,
  };

  it("acepta la sesión con sus movimientos, el resumen y la caja cerrada", () => {
    expect(cashSessionSchema.safeParse({ ...session, movements: [movement] }).success).toBe(true);
    expect(cashSessionSummarySchema.safeParse({ ...session, movementCount: 1 }).success).toBe(true);
    const bookCash = { pyg: "0", usdMinor: "0" };
    expect(currentCashSessionOutput.safeParse({ session: null, bookCash }).success).toBe(true);
  });

  it("no deja colar claves ajenas, como un costo o el tenant", () => {
    for (const extra of [{ costPyg: "1" }, { tenantId: USER }, { marginPct: 1 }]) {
      expect(cashSessionSchema.safeParse({ ...session, movements: [], ...extra }).success).toBe(
        false,
      );
    }
    expect(
      cashSessionSchema.safeParse({ ...session, movements: [{ ...movement, landedCostPyg: "1" }] })
        .success,
    ).toBe(false);
  });

  it("el dinero sale como string, nunca como number", () => {
    expect(
      cashSessionSchema.safeParse({ ...session, expectedPyg: 650000, movements: [] }).success,
    ).toBe(false);
  });
});

describe("RN-CAJ-03 · fondo y contado en dólares: contrato de entrada", () => {
  it("acepta 14 cifras y rechaza 15: valuar la diferencia no desborda la base", () => {
    const accepted = (usd: string) => [
      openCashSessionInput.safeParse({ openingPyg: "0", openingUsdMinor: usd }).success,
      closeCashSessionInput.safeParse({
        sessionId: SESSION,
        countedPyg: "0",
        countedUsdMinor: usd,
      }).success,
    ];

    expect(accepted("99999999999999")).toEqual([true, true]);
    expect(accepted("100000000000000")).toEqual([false, false]);
  });
});

describe("RN-CAJ-01, RN-CAJ-04 · nota y tipo de cambio de una diferencia: contrato de entrada", () => {
  const open = { openingPyg: "0", openingUsdMinor: "100" };
  const close = { sessionId: SESSION, countedPyg: "0", countedUsdMinor: "100" };

  it("abrir y cerrar aceptan la nota y el tipo de cambio", () => {
    const extra = { note: "Sobran dólares", fxRateToPyg: "7300" };
    expect(openCashSessionInput.safeParse({ ...open, ...extra }).success).toBe(true);
    expect(closeCashSessionInput.safeParse({ ...close, ...extra }).success).toBe(true);
  });

  it.each(["0", "-1", "abc", "1000000"])("rechazan el tipo de cambio %s", (fxRateToPyg) => {
    expect(openCashSessionInput.safeParse({ ...open, fxRateToPyg }).success).toBe(false);
    expect(closeCashSessionInput.safeParse({ ...close, fxRateToPyg }).success).toBe(false);
  });
});
