import {
  sourcingAssumptionsSchema,
  type SourcingAssumptions,
  type SourcingScenarioDto,
} from "@joda/contracts";
import type { ScenarioLineRow, ScenarioRow } from "./repository.js";

/** El jsonb `assumptions` lo escribe solo esta API con ese esquema: leerlo con otra forma es un dato corrupto, no un caso de negocio. */
export function readAssumptions(value: unknown): SourcingAssumptions {
  return sourcingAssumptionsSchema.parse(value);
}

function toLine(line: ScenarioLineRow): SourcingScenarioDto["lines"][number] {
  return {
    id: line.id,
    scenarioId: line.scenario_id,
    supplierId: line.supplier_id,
    variantId: line.variant_id,
    variantLabel: line.variant_label,
    qty: line.qty.toFixed(),
    unitPriceMinor: line.unit_price_minor.toString(),
    currency: line.currency as SourcingScenarioDto["lines"][number]["currency"],
    fxAssumed: line.fx_assumed.toFixed(),
    leadTimeDays: line.lead_time_days,
    projectedLandedPyg: line.projected_landed_pyg.toString(),
    projectedPricePyg: line.projected_price_pyg.toString(),
    projectedMarginPct: line.projected_margin_pct?.toFixed() ?? null,
  };
}

/** DTO administrativo: lleva costos y márgenes de proveedor, solo para quien tiene `market.sourcing:read`. */
export function toScenario(row: ScenarioRow): SourcingScenarioDto {
  return {
    id: row.id,
    name: row.name,
    assumptions: readAssumptions(row.assumptions),
    convertedToPurchaseOrderId: row.converted_to_po_id,
    createdBy: row.created_by,
    createdAt: row.created_at.toISOString(),
    lines: row.sourcing_scenario_lines.map(toLine),
  };
}
