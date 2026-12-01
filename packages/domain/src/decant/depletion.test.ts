import { describe, expect, it } from "vitest";
import { InvalidDecantInputError } from "../shared/errors.js";
import { Money } from "../shared/money.js";
import { Quantity } from "../shared/quantity.js";
import { evaluateBulkLotDepletion } from "./depletion.js";

const base = {
  lotId: "lot-bulk-1",
  unusableResidueMl: Quantity.ml(2.5),
  unitCost: Money.pyg(11_972n),
  hasLiveReservation: false,
};

describe("RN-LOT-04, RF-FRA-09 · evaluateBulkLotDepletion — agotar un frasco", () => {
  it("con umbral 2,5 y el granel en 2,3 ml: merma −2,3 a su costo real y el lote se agota", () => {
    const result = evaluateBulkLotDepletion({ ...base, remaining: Quantity.ml(2.3) });

    // 2,3 × 11.972 = 27.535,6 → 27.536 (el redondeo es el de Money.times).
    expect(result).toEqual({
      kind: "depleted",
      writeOff: {
        lotId: "lot-bulk-1",
        qty: Quantity.ml(-2.3),
        movementType: "waste",
        totalCost: Money.pyg(27_536n),
      },
    });
  });

  it("el saldo igual al umbral también agota el frasco (llega o baja)", () => {
    const result = evaluateBulkLotDepletion({ ...base, remaining: Quantity.ml(2.5) });

    expect(result).toMatchObject({
      kind: "depleted",
      writeOff: { qty: Quantity.ml(-2.5), totalCost: Money.pyg(29_930n) },
    });
  });

  it("con más saldo que el umbral el frasco sigue abierto y no se da de baja nada", () => {
    const result = evaluateBulkLotDepletion({ ...base, remaining: Quantity.ml(2.501) });

    expect(result).toEqual({ kind: "open", reason: "ABOVE_THRESHOLD" });
  });

  it("un frasco vacío se cierra sin movimiento: el ledger no admite qty = 0", () => {
    const result = evaluateBulkLotDepletion({ ...base, remaining: Quantity.ml(0) });

    expect(result).toEqual({ kind: "depleted", writeOff: null });
  });

  it("con umbral 0 solo el frasco vacío se cierra", () => {
    const threshold = { ...base, unusableResidueMl: Quantity.ml(0) };

    expect(evaluateBulkLotDepletion({ ...threshold, remaining: Quantity.ml(0.001) })).toEqual({
      kind: "open",
      reason: "ABOVE_THRESHOLD",
    });
    expect(evaluateBulkLotDepletion({ ...threshold, remaining: Quantity.ml(0) })).toEqual({
      kind: "depleted",
      writeOff: null,
    });
  });

  it("un lote sin costo da de baja el residuo a cero Gs. (la capa queda en 0)", () => {
    const result = evaluateBulkLotDepletion({
      ...base,
      remaining: Quantity.ml(1),
      unitCost: Money.pyg(0n),
    });

    expect(result).toMatchObject({ kind: "depleted", writeOff: { totalCost: Money.pyg(0n) } });
  });

  it("con una reserva viva de otra orden atada al frasco no se cierra: se le prometió ese granel", () => {
    const result = evaluateBulkLotDepletion({
      ...base,
      remaining: Quantity.ml(2.3),
      hasLiveReservation: true,
    });

    expect(result).toEqual({ kind: "open", reason: "LIVE_RESERVATION" });
  });

  it("por encima del umbral gana ABOVE_THRESHOLD aunque haya reservas", () => {
    const result = evaluateBulkLotDepletion({
      ...base,
      remaining: Quantity.ml(10),
      hasLiveReservation: true,
    });

    expect(result).toEqual({ kind: "open", reason: "ABOVE_THRESHOLD" });
  });

  it("un saldo negativo es un bug, no un caso de negocio", () => {
    expect(() => evaluateBulkLotDepletion({ ...base, remaining: Quantity.ml(-0.1) })).toThrow(
      InvalidDecantInputError,
    );
  });

  it("el fondo se mide en ml: unidades en el saldo o en el umbral es un bug", () => {
    expect(() => evaluateBulkLotDepletion({ ...base, remaining: Quantity.units(1) })).toThrow(
      InvalidDecantInputError,
    );
    expect(() =>
      evaluateBulkLotDepletion({
        ...base,
        remaining: Quantity.ml(1),
        unusableResidueMl: Quantity.units(2),
      }),
    ).toThrow(InvalidDecantInputError);
  });
});
