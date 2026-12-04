import { describe, expect, it } from "vitest";
import { InvalidSealedLotRestorationInputError } from "../shared/errors.js";
import { Money } from "../shared/money.js";
import type { IdGenerator } from "../shared/ports.js";
import { Quantity } from "../shared/quantity.js";
import {
  planSealedLotRestoration,
  type OpenedSealedLotSnapshot,
  type SealedLotRestorationInput,
} from "./sealedLotRestoration.js";

const ids: IdGenerator = { next: () => "LOT-NEW" };

function openedLot(overrides: Partial<OpenedSealedLotSnapshot> = {}): OpenedSealedLotSnapshot {
  return {
    id: "LOT-LAY-001",
    status: "open_for_decant",
    variantIsSerialized: false,
    onHand: Quantity.units(0),
    qtyInitial: Quantity.units(1),
    unitLandedCostPyg: Money.pyg(1_496_500n),
    unitCost: Money.of(19_000n, "USD"),
    ...overrides,
  };
}

function input(overrides: Partial<SealedLotRestorationInput> = {}): SealedLotRestorationInput {
  return {
    openedLot: openedLot(),
    bulkLotCount: 1,
    bulkOnHand: Quantity.ml(0),
    bulkWasUsed: false,
    alreadyRestored: Quantity.units(0),
    qty: Quantity.units(1),
    idGenerator: ids,
    ...overrides,
  };
}

describe("caso borde 22, RN-LOT-03 · alta de un lote sellado que corrige una apertura errónea", () => {
  it("con el granel ya dado de baja, repone el frasco con el costo del que se abrió, copiado sin recalcular", () => {
    const result = planSealedLotRestoration(input());

    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("expected ok");
    expect(result.value).toEqual({
      lotId: "LOT-NEW",
      qtyInitial: Quantity.units(1),
      landedCostPyg: Money.pyg(1_496_500n),
      unitLandedCostPyg: Money.pyg(1_496_500n),
      unitCost: Money.of(19_000n, "USD"),
    });
  });

  it("varios frascos: el costo puesto del lote es el de un frasco por la cantidad, y el unitario no cambia", () => {
    const result = planSealedLotRestoration(
      input({ openedLot: openedLot({ qtyInitial: Quantity.units(3) }), qty: Quantity.units(2) }),
    );

    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("expected ok");
    expect(result.value.qtyInitial).toEqual(Quantity.units(2));
    expect(result.value.landedCostPyg).toEqual(Money.pyg(2_993_000n));
    expect(result.value.unitLandedCostPyg).toEqual(Money.pyg(1_496_500n));
  });

  it("un lote que no está abierto no se corrige con esto: nada que reponer", () => {
    const result = planSealedLotRestoration(
      input({ openedLot: openedLot({ status: "available" }) }),
    );

    expect(result).toEqual({
      ok: false,
      error: { code: "OPENED_LOT_NOT_OPENED", status: "available" },
    });
  });

  it("RN-SER-02 · un lote de una variante serializada no se repone: lleva unidades con serie", () => {
    const result = planSealedLotRestoration(
      input({ openedLot: openedLot({ variantIsSerialized: true }) }),
    );

    expect(result).toEqual({ ok: false, error: { code: "OPENED_LOT_SERIALIZED" } });
  });

  it("una apertura deja el lote sin frascos: un lote abierto que todavía tiene saldo no es una apertura que corregir", () => {
    const result = planSealedLotRestoration(
      input({ openedLot: openedLot({ onHand: Quantity.units(1) }) }),
    );

    expect(result).toEqual({
      ok: false,
      error: { code: "OPENED_LOT_WITH_STOCK", onHand: Quantity.units(1) },
    });
  });

  it("una apertura siempre deja un granel: sin ningún lote hijo no hay nada que dar de baja ni corregir", () => {
    const result = planSealedLotRestoration(input({ bulkLotCount: 0 }));

    expect(result).toEqual({ ok: false, error: { code: "BULK_MISSING" } });
  });

  it("si el granel se usó de verdad (decant, merma), la apertura no fue un error: se rechaza aunque el saldo sea cero", () => {
    const result = planSealedLotRestoration(input({ bulkWasUsed: true }));

    expect(result).toEqual({ ok: false, error: { code: "BULK_WAS_USED" } });
  });

  it("con granel todavía en saldo, el frasco existiría dos veces: se rechaza hasta darlo de baja", () => {
    const result = planSealedLotRestoration(input({ bulkOnHand: Quantity.ml(125) }));

    expect(result).toEqual({
      ok: false,
      error: { code: "BULK_NOT_WRITTEN_OFF", onHand: Quantity.ml(125) },
    });
  });

  it("no se repone más de lo que se abrió, contando lo ya repuesto: la segunda alta del mismo frasco se rechaza", () => {
    const result = planSealedLotRestoration(input({ alreadyRestored: Quantity.units(1) }));

    expect(result).toEqual({
      ok: false,
      error: {
        code: "RESTORATION_EXCEEDS_OPENED",
        opened: Quantity.units(1),
        alreadyRestored: Quantity.units(1),
      },
    });
  });

  it("una cantidad que no son frascos enteros y positivos es un bug del llamador, no un fallo del negocio", () => {
    expect(() => planSealedLotRestoration(input({ qty: Quantity.ml(1) }))).toThrow(
      InvalidSealedLotRestorationInputError,
    );
    expect(() => planSealedLotRestoration(input({ qty: Quantity.units(0) }))).toThrow(
      InvalidSealedLotRestorationInputError,
    );
  });
});
