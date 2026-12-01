// Disponibilidad de una variante de decant bajo pedido (RN-FRA-06;
// docs/domain-contracts.md §6.2). No devuelve un Result: la disponibilidad
// siempre se puede calcular, aunque dé cero — no hay ningún fallo de
// negocio que rechazar acá, solo un número que mostrarle al cliente.
import { InvalidDecantInputError } from "../shared/errors.js";
import type { Percentage } from "../shared/percentage.js";
import { Quantity } from "../shared/quantity.js";

export interface DecantAvailabilityBomComponent {
  readonly available: Quantity;
  readonly perUnit: Quantity;
}

export interface DecantAvailabilityInput {
  readonly bulkAvailable: Quantity;
  readonly mlPerUnit: number;
  readonly wasteFactor: Percentage;
  readonly bom: readonly DecantAvailabilityBomComponent[];
}

/** Qué limita la disponibilidad: el líquido del granel o algún insumo del BOM (RN-FRA-06). */
export type DecantAvailabilityLimit = "liquid" | "supplies";

export interface DecantAvailabilityBreakdown {
  /** `piso(granel / (ml por unidad × (1 + merma)))`. */
  readonly byLiquid: number;
  /** El mínimo entre los insumos del BOM, o `null` si no hay insumos que limiten. */
  readonly bySupplies: number | null;
  /** `mín(byLiquid, bySupplies)`. */
  readonly available: number;
  /** El insumo gana solo si da estrictamente menos que el líquido; un empate se atribuye al líquido. */
  readonly limitedBy: DecantAvailabilityLimit;
}

/**
 * RN-FRA-06 · lo mismo que `decantAvailability`, con las dos mitades a la vista
 * (para decirle al personal qué falta). Sin insumos que limiten (`bom` vacío),
 * la disponibilidad es solo la del líquido.
 */
export function decantAvailabilityBreakdown(
  input: DecantAvailabilityInput,
): DecantAvailabilityBreakdown {
  if (!Number.isFinite(input.mlPerUnit) || input.mlPerUnit <= 0) {
    throw new InvalidDecantInputError(
      `decantAvailability requiere mlPerUnit positivo y finito, recibido ${input.mlPerUnit}.`,
    );
  }

  const mlPerUnitWithWaste = input.mlPerUnit * (1 + input.wasteFactor.value);
  const byLiquid = Math.floor(input.bulkAvailable.value / mlPerUnitWithWaste);

  let bySupplies: number | null = null;
  for (const component of input.bom) {
    if (!(component.perUnit.value > 0)) {
      throw new InvalidDecantInputError(
        `decantAvailability requiere perUnit positivo por componente del BOM, recibido ${component.perUnit.value}.`,
      );
    }
    const bySupply = Math.floor(component.available.value / component.perUnit.value);
    bySupplies = bySupplies === null ? bySupply : Math.min(bySupplies, bySupply);
  }

  if (bySupplies !== null && bySupplies < byLiquid) {
    return { byLiquid, bySupplies, available: bySupplies, limitedBy: "supplies" };
  }
  return { byLiquid, bySupplies, available: byLiquid, limitedBy: "liquid" };
}

/**
 * RN-FRA-06 · el mínimo entre lo que da el líquido (piso del granel
 * disponible sobre ml por unidad, con su merma incluida) y lo que da cada
 * insumo del BOM (piso del disponible sobre lo que consume una unidad). Sin
 * insumos que limiten (`bom` vacío), la disponibilidad es solo la del
 * líquido.
 *
 * **Ejemplo verificado.** Granel 114,65 ml, decant de 10 ml al 2%, 99
 * viales, 99 atomizadores, 199 etiquetas → `por_líquido` = piso(114,65 /
 * 10,2) = 11; `por_insumos` = mín(99, 99, 199) = 99; disponible = 11.
 */
export function decantAvailability(input: DecantAvailabilityInput): number {
  return decantAvailabilityBreakdown(input).available;
}

/**
 * RN-FRA-06 · el «granel disponible» de una variante bajo pedido (decisión de
 * WP-C13d). `plan` exige que UN frasco alcance solo para la orden completa (nunca
 * abre uno ni reparte la orden entre varios), así que sumar los frascos abiertos
 * sobreestima: dos frascos de 6 ml no dan un decant de 10 ml. El granel que cuenta
 * es el del frasco con más libre, y nunca más que el disponible de la variante (que
 * además descuenta las reservas que no están atadas a un lote). Sin frascos
 * abiertos, cero.
 *
 * Es la opción más restrictiva: puede subestimar cuántas órdenes de a una caben en
 * varios frascos, pero no ofrece una orden que `plan` rechazaría.
 */
export function largestBulkAvailable(
  freePerLot: readonly Quantity[],
  variantAvailable: Quantity,
): Quantity {
  const largest = freePerLot.reduce(
    (max, free) => (free.compare(max) > 0 ? free : max),
    Quantity.zero("ml"),
  );
  return largest.compare(variantAvailable) <= 0 ? largest : variantAvailable;
}

/** El estado con el que el público ve una disponibilidad: nunca el número (docs/frontend-spec.md §8.1). */
export type AvailabilityState = "available" | "last_units" | "out_of_stock";

/** Hasta cuántas unidades se muestra «Últimas unidades» (docs/frontend-spec.md §8.1: más de 3 disponible, de 1 a 3 últimas, 0 agotado). */
const LAST_UNITS_MAX = 3;

/** La disponibilidad como estado: es lo único de ella que sale hacia el público. */
export function availabilityState(available: number): AvailabilityState {
  if (available <= 0) return "out_of_stock";
  return available <= LAST_UNITS_MAX ? "last_units" : "available";
}
