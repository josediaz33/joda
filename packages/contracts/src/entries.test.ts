import { describe, expect, it } from "vitest";
import { createEntryInput } from "./entries.js";

const ID = "11111111-1111-4111-a111-111111111111";
const OTHER = "22222222-2222-4222-a222-222222222222";

describe("RN-TES-10 · la entrada de un gasto o un ingreso manual es estricta y el dinero viaja como string", () => {
  const input = {
    accountId: ID,
    direction: "out",
    categoryId: OTHER,
    amountMinor: "250000",
    concept: "Luz del local",
  };

  it("acepta lo mínimo, con comprobante, fecha y cambio opcionales", () => {
    expect(createEntryInput.parse(input)).toEqual(input);
    expect(
      createEntryInput.parse({
        ...input,
        concept: "  Luz  ",
        reference: " FAC 001-001-123 ",
        occurredAt: "2026-12-01T10:00:00.000Z",
        fxRateToPyg: "7300.5",
      }),
    ).toMatchObject({ concept: "Luz", reference: "FAC 001-001-123" });
  });

  it.each([
    ["claves de más (la moneda sale de la cuenta)", { ...input, currency: "PYG" }],
    ["sin categoría", { ...input, categoryId: undefined }],
    ["sin concepto", { ...input, concept: undefined }],
    ["concepto vacío", { ...input, concept: "   " }],
    ["concepto de más de 200", { ...input, concept: "x".repeat(201) }],
    ["comprobante vacío", { ...input, reference: "  " }],
    ["comprobante de más de 200", { ...input, reference: "x".repeat(201) }],
    ["sentido inválido", { ...input, direction: "sideways" }],
    ["importe cero", { ...input, amountMinor: "0" }],
    ["importe negativo", { ...input, amountMinor: "-5" }],
    ["importe numérico", { ...input, amountMinor: 100 }],
    ["importe decimal", { ...input, amountMinor: "10.5" }],
    ["importe de más de 14 dígitos", { ...input, amountMinor: "123456789012345" }],
    ["cambio en cero", { ...input, fxRateToPyg: "0" }],
    ["fecha sin hora", { ...input, occurredAt: "2026-12-01" }],
    ["cuenta que no es un id", { ...input, accountId: "banco" }],
  ])("rechaza %s", (_name, body) => {
    expect(createEntryInput.safeParse(body).success).toBe(false);
  });
});
