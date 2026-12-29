import { describe, expect, it } from "vitest";
import { checkStep, reachableStep, stepOfField } from "./checkout-steps";
import { EMPTY_ORDER_FORM, type OrderFormValues } from "./order";

const ZONES = ["encarnacion"];
const FILLED: OrderFormValues = {
  name: "Ana Benítez",
  phone: "0981 123 456",
  fulfillment: "delivery",
  zone: "encarnacion",
  payment: "cash",
  notes: "",
};

describe("WP-S21 · cada paso del pedido valida solo sus campos (ADR-027)", () => {
  it("el paso de entrega no reclama la forma de pago", () => {
    const check = checkStep(EMPTY_ORDER_FORM, ZONES, 1);

    expect(Object.keys(check.errors)).toEqual(["name", "phone", "fulfillment"]);
    expect(check.firstInvalid).toBe("name");
  });

  it("con delivery pide la zona en el paso de entrega", () => {
    const check = checkStep({ ...FILLED, zone: "" }, ZONES, 1);

    expect(check.firstInvalid).toBe("zone");
  });

  it("el paso de pago reclama la forma de pago aunque falte la entrega", () => {
    const check = checkStep(EMPTY_ORDER_FORM, ZONES, 2);

    expect(Object.keys(check.errors)).toEqual(["payment"]);
  });

  it("un paso completo no tiene errores", () => {
    expect(checkStep(FILLED, ZONES, 1).firstInvalid).toBeNull();
    expect(checkStep(FILLED, ZONES, 2).firstInvalid).toBeNull();
  });

  it("no deja llegar más allá del primer paso incompleto", () => {
    expect(reachableStep(EMPTY_ORDER_FORM, ZONES, 3)).toBe(1);
    expect(reachableStep({ ...FILLED, payment: "" }, ZONES, 3)).toBe(2);
    expect(reachableStep(FILLED, ZONES, 3)).toBe(3);
  });

  it("cada campo pertenece a un paso", () => {
    expect(stepOfField("phone")).toBe(1);
    expect(stepOfField("notes")).toBe(2);
  });
});
