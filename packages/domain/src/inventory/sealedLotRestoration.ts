// Alta de un lote sellado por ajuste (caso borde 22, RN-LOT-03; WP-C11b). Una
// apertura registrada por error no se revierte reabriendo el lote: un sellado
// abierto es terminal y el ledger no se edita. Se corrige con DOS ajustes con
// motivo: uno que da de baja el granel (`adjustment` negativo por su saldo,
// que ya existe: `inventory.adjustment.create`) y este, que da de alta un lote
// sellado nuevo con el frasco que nunca se abrió.
//
// El costo NO se declara: el lote nuevo hereda el del frasco que se abrió
// (el mismo `unit_cost_minor`, moneda, tipo de cambio y costo puesto en
// guaraníes, copiados tal cual, sin recalcular). Así un ajuste no puede
// inventar valor de inventario: como mucho devuelve el que el frasco ya tenía.
//
// Tres guardas impiden que el alta duplique valor:
//   · el granel hijo tiene que estar dado de baja (saldo cero): si no, el
//     frasco existiría dos veces, como granel y como sellado;
//   · el granel no puede haberse usado de verdad (decants, mermas, ventas):
//     un granel agotado por un decant no es una apertura errónea, y reponer
//     el sellado crearía mercadería de la nada;
//   · lo que se repone en total no supera lo que se abrió: dar de alta el
//     mismo frasco dos veces (o más frascos que los abiertos) se rechaza.
//
// Esta función es pura: no lee ni escribe. Quien orquesta tiene que haber
// bloqueado el lote abierto antes de leer `alreadyRestored` (RN-RES-07); sin
// eso, dos altas simultáneas ven lo mismo y reponen el doble.
import { InvalidSealedLotRestorationInputError } from "../shared/errors.js";
import type { Money } from "../shared/money.js";
import type { IdGenerator } from "../shared/ports.js";
import type { Quantity } from "../shared/quantity.js";
import { err, ok, type Result } from "../shared/result.js";
import type { LotStatus } from "./allocation.js";

/** El lote sellado que se abrió por error, con el costo del frasco. */
export interface OpenedSealedLotSnapshot {
  readonly id: string;
  readonly status: LotStatus;
  /** `product_variants.is_serialized` de su variante: un reloj no se abre ni se repone sin serial. */
  readonly variantIsSerialized: boolean;
  /** `inventory_lots.qty_initial`, en `unit`: cuántos frascos nacieron en este lote (1 si ya se separó). */
  readonly qtyInitial: Quantity;
  /** `unit_landed_cost_pyg`: el costo puesto de UN frasco en guaraníes. */
  readonly unitLandedCostPyg: Money;
  /** `inventory_balances.on_hand` del propio lote abierto, en `unit`: una apertura lo deja en cero. */
  readonly onHand: Quantity;
  /** `unit_cost_minor` con su moneda: el costo de compra de UN frasco (informativo). */
  readonly unitCost: Money;
}

export interface SealedLotRestorationInput {
  readonly openedLot: OpenedSealedLotSnapshot;
  /** Cuántos lotes de granel hijos tiene el lote abierto: una apertura siempre deja uno. */
  readonly bulkLotCount: number;
  /** Saldo (`on_hand`, ml) de todos los lotes de granel hijos del lote abierto. */
  readonly bulkOnHand: Quantity;
  /** Algún lote hijo tiene un movimiento que no es la apertura ni un ajuste: el granel se usó. */
  readonly bulkWasUsed: boolean;
  /** Frascos que ya se repusieron antes desde este mismo lote abierto, en `unit`. */
  readonly alreadyRestored: Quantity;
  /** Frascos a reponer, en `unit` y enteros. */
  readonly qty: Quantity;
  readonly idGenerator: IdGenerator;
}

export type SealedLotRestorationError =
  | { readonly code: "OPENED_LOT_NOT_OPENED"; readonly status: LotStatus }
  | { readonly code: "OPENED_LOT_SERIALIZED" }
  | { readonly code: "OPENED_LOT_WITH_STOCK"; readonly onHand: Quantity }
  | { readonly code: "BULK_MISSING" }
  | { readonly code: "BULK_WAS_USED" }
  | { readonly code: "BULK_NOT_WRITTEN_OFF"; readonly onHand: Quantity }
  | {
      readonly code: "RESTORATION_EXCEEDS_OPENED";
      readonly opened: Quantity;
      readonly alreadyRestored: Quantity;
    };

export interface SealedLotRestoration {
  /** Id del lote sellado nuevo, del `IdGenerator`. */
  readonly lotId: string;
  /** Con cuántos frascos nace: lo pedido. */
  readonly qtyInitial: Quantity;
  /** Costo puesto del lote entero: `unitLandedCostPyg × qty`. También es el `total_cost_pyg` de la entrada. */
  readonly landedCostPyg: Money;
  readonly unitLandedCostPyg: Money;
  readonly unitCost: Money;
}

/**
 * Caso borde 22 · da de alta el lote sellado que corrige una apertura errónea.
 *
 * **Ejemplo.** Se abrió por error un Layton de 1.496.500 Gs. (granel de 125 ml
 * a 11.972 Gs./ml). Primero un ajuste negativo de 125 ml deja el granel en
 * cero; después esta función repone 1 frasco con 1.496.500 Gs. de costo. Una
 * segunda alta del mismo frasco da `RESTORATION_EXCEEDS_OPENED`.
 */
export function planSealedLotRestoration(
  input: SealedLotRestorationInput,
): Result<SealedLotRestoration, SealedLotRestorationError> {
  const { openedLot, qty } = input;
  if (qty.uom !== "unit" || !Number.isInteger(qty.value) || qty.value <= 0) {
    throw new InvalidSealedLotRestorationInputError(
      `la cantidad a reponer es de frascos enteros y positivos, no ${qty.value} ${qty.uom}`,
    );
  }

  if (openedLot.status !== "open_for_decant") {
    return err({ code: "OPENED_LOT_NOT_OPENED", status: openedLot.status });
  }
  if (openedLot.variantIsSerialized) return err({ code: "OPENED_LOT_SERIALIZED" });
  // Una apertura saca el frasco del lote y deja un granel: sin eso, no hay nada que corregir.
  if (openedLot.onHand.value > 0) {
    return err({ code: "OPENED_LOT_WITH_STOCK", onHand: openedLot.onHand });
  }
  if (input.bulkLotCount < 1) return err({ code: "BULK_MISSING" });
  if (input.bulkWasUsed) return err({ code: "BULK_WAS_USED" });
  if (input.bulkOnHand.value > 0) {
    return err({ code: "BULK_NOT_WRITTEN_OFF", onHand: input.bulkOnHand });
  }
  if (input.alreadyRestored.plus(qty).value > openedLot.qtyInitial.value) {
    return err({
      code: "RESTORATION_EXCEEDS_OPENED",
      opened: openedLot.qtyInitial,
      alreadyRestored: input.alreadyRestored,
    });
  }

  return ok({
    lotId: input.idGenerator.next(),
    qtyInitial: qty,
    landedCostPyg: openedLot.unitLandedCostPyg.times(qty.value),
    unitLandedCostPyg: openedLot.unitLandedCostPyg,
    unitCost: openedLot.unitCost,
  });
}
