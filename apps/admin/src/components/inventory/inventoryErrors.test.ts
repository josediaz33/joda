import { describe, expect, it } from "vitest";
import { inventoryErrorMessage, isUncertainOutcome } from "./inventoryErrors";

// docs/api-conventions.md §5 (idempotencia): solo un resultado incierto se reintenta con la misma clave.

function apiError(appCode: string | null, message = "x") {
  return Object.assign(new Error(message), { data: appCode === null ? {} : { appCode } });
}

describe("docs/api-conventions.md §5 · cuándo no se sabe si la operación se registró (WP-E06)", () => {
  it("un 500 INTERNAL es incierto: pudo confirmarse antes de fallar la respuesta", () => {
    expect(isUncertainOutcome(apiError("INTERNAL"))).toBe(true);
  });

  it("un error de red o de parseo, sin código de la API, es incierto", () => {
    expect(isUncertainOutcome(new TypeError("Failed to fetch"))).toBe(true);
    expect(isUncertainOutcome(new SyntaxError("Unexpected token < in JSON"))).toBe(true);
  });

  it("un conflicto conocido, una validación, un 404 o un BAD_REQUEST no registraron nada", () => {
    expect(isUncertainOutcome(apiError("CONFLICT_LOT_NOT_OPENABLE"))).toBe(false);
    expect(isUncertainOutcome(apiError("VALIDATION_QTY_MUST_BE_INTEGER"))).toBe(false);
    expect(isUncertainOutcome(apiError("NOT_FOUND"))).toBe(false);
    expect(isUncertainOutcome(apiError("BAD_REQUEST"))).toBe(false);
  });

  it("el mensaje de un resultado incierto invita a reintentar desde el mismo diálogo", () => {
    const message = inventoryErrorMessage(apiError("INTERNAL"), "No se pudo.", {
      action: "adjust",
      uom: "unit",
    });

    expect(message).toBe(
      "No se pudo. Reintentá desde acá: es seguro, no se duplica. Si cerrás este diálogo, revisá antes el historial del lote.",
    );
  });

  it("el mensaje de un conflicto conocido no lo dice", () => {
    const message = inventoryErrorMessage(apiError("CONFLICT_LOT_RESERVED"), "No se pudo.", {
      action: "open",
      uom: "unit",
    });

    expect(message).not.toContain("Reintentá desde acá");
  });
});
