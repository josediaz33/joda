import { describe, expect, it } from "vitest";
import { isStalePurchasingError, purchasingErrorMessage } from "./purchasingErrors";

// docs/api-conventions.md §9 (errores con `appCode` estable) y §5 (idempotencia), WP-E09.

function apiError(appCode: string | null, message = "Mensaje de la API.") {
  return Object.assign(new Error(message), { data: appCode === null ? {} : { appCode } });
}

describe("RF-MKT-06 / RF-SRC-05 · los conflictos de compras se explican en español (WP-E09)", () => {
  it.each([
    ["CONFLICT_SCENARIO_SUPPLIER_MISMATCH", /otro proveedor/],
    ["CONFLICT_RECEIPT_LINE_VARIANT", /no corresponde al producto de la orden/],
    ["CONFLICT_RECEIPT_NOT_DRAFT", /ya fue contabilizada o cancelada/],
    ["CONFLICT_SCENARIO_ALREADY_CONVERTED", /ya se convirtió en una orden/],
    ["FORBIDDEN_INSUFFICIENT_PERMISSION", /no tiene permiso/],
    ["NOT_FOUND", /no está disponible/],
    ["VALIDATION_SCENARIO_LABEL_REQUIRED", /elegí cuál convertir/],
    ["VALIDATION_SCENARIO_MIXED_FX", /un solo tipo de cambio estimado/],
    ["VALIDATION_SCENARIO_MIXED_CURRENCY", /una sola moneda/],
  ])("%s tiene un mensaje propio", (code, expected) => {
    expect(purchasingErrorMessage(apiError(code), "Falló.")).toMatch(expected);
  });

  it("otro conflicto o validación de negocio usa el texto de la API", () => {
    expect(
      purchasingErrorMessage(
        apiError("CONFLICT_RECEIPT_OVER_ORDERED", "No se puede recibir más."),
        "x",
      ),
    ).toBe("No se puede recibir más.");
  });

  it("un resultado incierto en una acción con Idempotency-Key invita a reintentar; sin ella, a revisar", () => {
    expect(purchasingErrorMessage(apiError("INTERNAL"), "No se pudo.", true)).toMatch(
      /reintentá desde acá/,
    );
    expect(purchasingErrorMessage(new TypeError("Failed to fetch"), "No se pudo.")).toMatch(
      /revisá la lista/,
    );
  });

  it("un rechazo conocido sin texto propio cae en el genérico, sin invitar a reintentar", () => {
    expect(purchasingErrorMessage(apiError("BAD_REQUEST"), "No se pudo.")).toBe("No se pudo.");
  });

  it("los conflictos de estado piden releer la pantalla", () => {
    expect(isStalePurchasingError(apiError("CONFLICT_RECEIPT_NOT_DRAFT"))).toBe(true);
    expect(isStalePurchasingError(apiError("CONFLICT_SCENARIO_ALREADY_CONVERTED"))).toBe(true);
    expect(isStalePurchasingError(apiError("CONFLICT_SCENARIO_SUPPLIER_MISMATCH"))).toBe(false);
    expect(isStalePurchasingError(new Error("red"))).toBe(false);
  });
});
