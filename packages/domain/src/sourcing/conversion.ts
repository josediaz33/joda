// Sourcing — de un escenario guardado a los términos de una orden de compra
// (RF-SRC-05, WP-C16b, docs/domain-rules.md RN-SRC-05). Cálculo puro: no lee
// el escenario, no crea la orden, no toca el ledger; `apps/api` le pasa las
// líneas ya leídas y escribe lo que esta función decide.
//
// Reusa `allocateFreight` (RN-COS-02) y `Money.times` (la única función de
// redondeo, RN-DIN-02) sin duplicarlos: el flete de la orden es la suma de lo
// que el escenario le asignó a las líneas elegidas, y el arancel ad valorem
// (RN-SRC-01) se redondea línea por línea, igual que en la proyección.
import { Money, type Currency } from "../shared/money.js";
import type { Quantity } from "../shared/quantity.js";
import { err, ok, type Result } from "../shared/result.js";
import {
  allocateFreight,
  type FreightError,
  type FreightLine,
  type FreightMethod,
} from "../procurement/freight.js";
import type { SourcingAssumptions } from "./scenario.js";

export interface ConversionLine {
  readonly id: string;
  /** 'A' | 'B' | ... — `undefined` es una línea sin alternativa. */
  readonly variantLabel?: string;
  readonly qty: Quantity;
  /** Precio del proveedor, por unidad, en la moneda extranjera de la línea. */
  readonly unitPrice: Money;
  /** fx asumido de la línea (`sourcing_scenario_lines.fx_assumed`). */
  readonly fxRateToPyg: number;
}

export interface ScenarioConversionInput {
  /** TODAS las líneas del escenario: el flete se repartió entre todas al proyectarlo (RN-SRC-01). */
  readonly lines: readonly ConversionLine[];
  readonly assumptions: SourcingAssumptions;
  /** La alternativa a convertir. Se omite si todas las líneas comparten la misma (o ninguna tiene). */
  readonly variantLabel?: string;
}

export interface PurchaseOrderTerms {
  /** Ids de las líneas del escenario que pasan a la orden, en el orden en que llegaron. */
  readonly lineIds: readonly string[];
  readonly currency: Currency;
  /** fx estimado de la orden: el que todas las líneas elegidas asumieron (el real se fija al recibir, RN-COS-01). */
  readonly fxRateToPyg: number;
  /** Flete que el escenario asignó a las líneas elegidas, en la moneda de la orden. */
  readonly freight: Money;
  /** Arancel ad valorem (RN-SRC-01) de las líneas elegidas, en la moneda de la orden. */
  readonly customs: Money;
  readonly freightMethod: FreightMethod;
}

export type ScenarioConversionError =
  | { readonly code: "NO_LINES" }
  /** El escenario compara más de una alternativa y no se dijo cuál convertir. */
  | { readonly code: "LABEL_REQUIRED"; readonly labels: readonly string[] }
  | { readonly code: "NO_LINES_FOR_LABEL"; readonly variantLabel: string }
  /** Una orden tiene una sola moneda: las líneas elegidas (o el flete) no la comparten. */
  | { readonly code: "MIXED_CURRENCY"; readonly currencies: readonly Currency[] }
  /** Una orden tiene un solo fx estimado: las líneas elegidas asumieron valores distintos. */
  | { readonly code: "MIXED_FX"; readonly rates: readonly number[] }
  | { readonly code: "FREIGHT_ALLOCATION_FAILED"; readonly reason: FreightError };

function toFreightLine(line: ConversionLine): FreightLine {
  return { id: line.id, value: line.unitPrice.times(line.qty.value), qty: line.qty };
}

/** Las etiquetas distintas, con `undefined` como una más (la línea sin alternativa). */
function distinctLabels(lines: readonly ConversionLine[]): (string | undefined)[] {
  return [...new Set(lines.map((line) => line.variantLabel))];
}

function selectLines(
  input: ScenarioConversionInput,
): Result<readonly ConversionLine[], ScenarioConversionError> {
  if (input.lines.length === 0) return err({ code: "NO_LINES" });

  if (input.variantLabel !== undefined) {
    const selected = input.lines.filter((line) => line.variantLabel === input.variantLabel);
    return selected.length === 0
      ? err({ code: "NO_LINES_FOR_LABEL", variantLabel: input.variantLabel })
      : ok(selected);
  }

  const labels = distinctLabels(input.lines);
  if (labels.length > 1) {
    return err({
      code: "LABEL_REQUIRED",
      labels: labels.filter((label): label is string => label !== undefined),
    });
  }
  return ok(input.lines);
}

/**
 * RN-SRC-05 · los términos de la orden de compra que sale de un escenario.
 * Todo lo que no se puede traducir a una sola orden se rechaza en vez de
 * promediarse o redondearse: una orden con moneda o fx mezclados no existe.
 */
export function deriveOrderFromScenario(
  input: ScenarioConversionInput,
): Result<PurchaseOrderTerms, ScenarioConversionError> {
  const selection = selectLines(input);
  if (!selection.ok) return selection;
  const selected = selection.value;

  const currencies = [
    ...new Set([
      input.assumptions.freightTotal.currency,
      ...selected.map((line) => line.unitPrice.currency),
    ]),
  ];
  if (currencies.length > 1) return err({ code: "MIXED_CURRENCY", currencies });
  const currency = currencies[0]!;

  const rates = [...new Set(selected.map((line) => line.fxRateToPyg))];
  if (rates.length > 1) return err({ code: "MIXED_FX", rates });

  const shares = allocateFreight({
    freight: input.assumptions.freightTotal,
    method: input.assumptions.freightMethod,
    lines: input.lines.map(toFreightLine),
  });
  if (!shares.ok) return err({ code: "FREIGHT_ALLOCATION_FAILED", reason: shares.error });

  const freight = selected.reduce(
    (sum, line) => sum.plus(shares.value.get(line.id)!),
    Money.zero(currency),
  );
  const customs = selected.reduce(
    (sum, line) =>
      sum.plus(line.unitPrice.times(line.qty.value).times(input.assumptions.tariffRate.value)),
    Money.zero(currency),
  );

  return ok({
    lineIds: selected.map((line) => line.id),
    currency,
    fxRateToPyg: rates[0]!,
    freight,
    customs,
    freightMethod: input.assumptions.freightMethod,
  });
}
