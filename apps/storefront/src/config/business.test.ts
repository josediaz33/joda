import { describe, expect, it } from "vitest";
import { PENDING, business, findPendingMarkers, whatsappDigits } from "./business";

describe("WP-S03 · configuración de negocio con marcadores [COMPLETAR: José] (ADR-027)", () => {
  it("el número pendiente no sirve para wa.me: el botón del pedido avisa", () => {
    expect(whatsappDigits({ whatsappNumber: PENDING })).toBeNull();
    expect(whatsappDigits({ whatsappNumber: "" })).toBeNull();
  });

  it("acepta un número internacional con o sin signos", () => {
    expect(whatsappDigits({ whatsappNumber: "+595 981 123 456" })).toBe("595981123456");
    expect(whatsappDigits({ whatsappNumber: "595981123456" })).toBe("595981123456");
  });

  it("lista cada valor pendiente para que WP-S04 corte el build de producción", () => {
    expect(findPendingMarkers(business)).toEqual([
      "whatsappNumber",
      "deliveryZones.0.label",
      "deliveryZones.0.shippingNote",
    ]);
    expect(findPendingMarkers({ name: "JODA", zones: [{ label: "Centro" }] })).toEqual([]);
  });

  it("las zonas tienen id único", () => {
    const ids = business.deliveryZones.map((zone) => zone.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
