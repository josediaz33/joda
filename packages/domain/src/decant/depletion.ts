// Agotar un frasco (RN-LOT-04, RF-FRA-09, WP-C13e): cuando lo que queda en el
// granel llega o baja del fondo no recuperable del producto, el residuo se da
// de baja COMPLETO como merma, con su costo real, y el lote se cierra. Sin esto
// cada frasco deja un faltante fantasma en el inventario (RN-FRA-05).
//
// Este módulo decide; quien orquesta (la API) escribe el movimiento y la capa
// de costo y cambia el estado del lote. Nada de acá toca el inventario.
import type { Money } from "../shared/money.js";
import type { Quantity } from "../shared/quantity.js";
import { InvalidDecantInputError } from "../shared/errors.js";
import type { MovementDraft } from "./execution.js";
import { evaluateUnusableResidue } from "./waste.js";

/** Por qué un granel que llegó al umbral se deja abierto. */
export type BulkLotKeptOpenReason =
  /** Todavía queda más que el fondo no recuperable: se sigue decantando. */
  | "ABOVE_THRESHOLD"
  /**
   * Otra orden tiene reservado granel atado a ESTE frasco (RN-RES-06). Dar de baja el
   * fondo completo le quitaría lo que se le prometió: se deja abierto y se vuelve a
   * evaluar cuando esa orden se ejecute.
   */
  | "LIVE_RESERVATION";

export type BulkLotDepletion =
  | { readonly kind: "open"; readonly reason: BulkLotKeptOpenReason }
  | {
      readonly kind: "depleted";
      /**
       * La merma del fondo, lista para el ledger. `null` si el frasco quedó en cero: el
       * ledger no admite `qty = 0` y no hay nada que dar de baja, pero el lote se cierra.
       */
      readonly writeOff: MovementDraft | null;
    };

export interface EvaluateBulkLotDepletionInput {
  readonly lotId: string;
  /** El saldo del granel DESPUÉS de los movimientos de la ejecución. */
  readonly remaining: Quantity;
  /** `perfume_details.unusable_residue_ml` del producto. */
  readonly unusableResidueMl: Quantity;
  /** Costo por ml del lote (`unit_landed_cost_pyg`): el residuo se valúa a su costo real. */
  readonly unitCost: Money;
  /** ¿Otra orden tiene una reserva viva atada a este lote? (la de la orden que se ejecuta ya se soltó). */
  readonly hasLiveReservation: boolean;
}

/**
 * RN-LOT-04 · decide si un granel que acaba de moverse se agota y qué se da de baja.
 *
 * **Ejemplo verificado (RN-LOT-04).** `unusable_residue_ml = 2,5` y el granel queda en
 * 2,3 ml → `waste −2,3` (a 11.972 Gs./ml, 27.536 Gs.) y el lote pasa a `depleted`.
 * El redondeo del importe es el de `Money.times` (RN-DIN-02), no uno propio.
 */
export function evaluateBulkLotDepletion(input: EvaluateBulkLotDepletionInput): BulkLotDepletion {
  if (input.remaining.uom !== "ml" || input.unusableResidueMl.uom !== "ml") {
    throw new InvalidDecantInputError(
      `El fondo no recuperable se mide en ml: saldo en ${input.remaining.uom}, umbral en ${input.unusableResidueMl.uom}.`,
    );
  }

  const residue = evaluateUnusableResidue({
    remaining: input.remaining,
    unusableResidueMl: input.unusableResidueMl,
  });
  if (residue.residueToWasteOff === null) {
    return { kind: "open", reason: "ABOVE_THRESHOLD" };
  }
  if (input.hasLiveReservation) {
    return { kind: "open", reason: "LIVE_RESERVATION" };
  }

  const wasteOff = residue.residueToWasteOff;
  if (wasteOff.value === 0) {
    return { kind: "depleted", writeOff: null };
  }
  return {
    kind: "depleted",
    writeOff: {
      lotId: input.lotId,
      qty: wasteOff.times(-1),
      movementType: "waste",
      totalCost: input.unitCost.times(wasteOff.value),
    },
  };
}
