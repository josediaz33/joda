import type { CashMovementDto, CashSessionDto, CashSessionSummaryDto } from "@joda/contracts";
import type { CashTotals } from "@joda/domain";
import type { CashMovementRow, CashSessionRow, CashSessionSummaryRow } from "./repository.js";

/** La categoría de un movimiento; `null` si no la lleva (transferencias) o no se ve. */
export function toCategoryRef(
  category: { id: string; name: string; system_code: string | null } | null,
): CashMovementDto["category"] {
  return category === null
    ? null
    : {
        id: category.id,
        name: category.name,
        code: category.system_code as NonNullable<CashMovementDto["category"]>["code"],
      };
}

const text = (value: bigint | null): string | null => (value === null ? null : value.toString());

export function toCashMovement(row: CashMovementRow): CashMovementDto {
  return {
    id: row.id,
    direction: row.direction as CashMovementDto["direction"],
    currency: row.currency as CashMovementDto["currency"],
    amountMinor: row.amount_minor.toString(),
    fxRateToPyg: row.fx_rate_to_pyg.toString(),
    amountPyg: row.amount_pyg.toString(),
    concept: row.concept,
    category: toCategoryRef(row.movement_categories),
    createdAt: row.created_at.toISOString(),
    createdBy: row.created_by,
  };
}

/**
 * Los campos de la sesión. `expected` es el esperado de AHORA (derivado del fondo y los
 * movimientos) para una sesión abierta; para una cerrada, el que quedó en el arqueo.
 */
function sessionFields(row: CashSessionRow, expected: CashTotals) {
  return {
    id: row.id,
    status: row.status as CashSessionDto["status"],
    openingPyg: row.opening_pyg.toString(),
    openingUsdMinor: row.opening_usd_minor.toString(),
    openedAt: row.opened_at.toISOString(),
    openedBy: row.opened_by,
    expectedPyg: (row.expected_pyg ?? expected.PYG.minor).toString(),
    expectedUsdMinor: (row.expected_usd_minor ?? expected.USD.minor).toString(),
    countedPyg: text(row.counted_pyg),
    countedUsdMinor: text(row.counted_usd_minor),
    differencePyg: text(row.difference_pyg),
    differenceUsdMinor: text(row.difference_usd_minor),
    closedAt: row.closed_at === null ? null : row.closed_at.toISOString(),
    closedBy: row.closed_by,
    closingNote: row.closing_note,
    openingNote: row.opening_note,
    openingFxRateToPyg: row.opening_fx_rate_to_pyg?.toString() ?? null,
    closingFxRateToPyg: row.closing_fx_rate_to_pyg?.toString() ?? null,
  };
}

export function toCashSession(
  row: CashSessionRow,
  movements: readonly CashMovementRow[],
  expected: CashTotals,
): CashSessionDto {
  return { ...sessionFields(row, expected), movements: movements.map(toCashMovement) };
}

export function toCashSessionSummary(
  row: CashSessionSummaryRow,
  expected: CashTotals,
): CashSessionSummaryDto {
  return { ...sessionFields(row, expected), movementCount: row._count.account_movements };
}
