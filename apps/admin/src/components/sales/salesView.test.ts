import { describe, expect, it } from "vitest";
import {
  customerText,
  calendarDateOrDash,
  missingRefundPermissions,
  orderActions,
  parsePygText,
  pygOrDash,
} from "./salesView";

describe("RN-VTA-02 · qué admite cada estado del pedido (WP-E08)", () => {
  it("un borrador se reserva, se cancela y se borra; no se cobra ni se anula", () => {
    expect(orderActions("draft")).toEqual({
      reserve: true,
      confirm: false,
      cancel: true,
      remove: true,
      refund: false,
    });
  });

  it("un pedido esperando el pago se cobra o se cancela; no se borra", () => {
    expect(orderActions("awaiting_payment")).toEqual({
      reserve: false,
      confirm: true,
      cancel: true,
      remove: false,
      refund: false,
    });
  });

  it("una venta cobrada o más avanzada solo se anula", () => {
    for (const status of ["paid", "preparing", "ready", "shipped", "delivered"] as const) {
      expect(orderActions(status)).toEqual({
        reserve: false,
        confirm: false,
        cancel: false,
        remove: false,
        refund: true,
      });
    }
  });

  it("un pedido cancelado o ya anulado no admite ninguna acción", () => {
    for (const status of ["cancelled", "refunded"] as const) {
      expect(Object.values(orderActions(status))).toEqual([false, false, false, false, false]);
    }
  });
});

describe("RN-VTA-03 · los cuatro permisos que pide anular (WP-E08)", () => {
  it("no falta ninguno para el dueño y el encargado", () => {
    expect(
      missingRefundPermissions([
        "sales.order:refund",
        "inventory.stock:read",
        "accounting.journal:read",
        "accounting.deposit:read",
        "sales.order:read",
      ]),
    ).toEqual([]);
  });

  it("dice cuáles faltan para el depósito y el vendedor", () => {
    expect(missingRefundPermissions(["inventory.stock:read"])).toEqual([
      "sales.order:refund",
      "accounting.journal:read",
      "accounting.deposit:read",
    ]);
  });
});

describe("frontend-spec.md §9 · los importes se escriben con formato de miles (WP-E08)", () => {
  it("quita los puntos y espacios y deja los dígitos", () => {
    expect(parsePygText("1.450.000")).toBe("1450000");
    expect(parsePygText("1 450 000")).toBe("1450000");
  });

  it("rechaza lo que no son solo dígitos", () => {
    expect(parsePygText("12,5")).toBeNull();
    expect(parsePygText("abc")).toBeNull();
    expect(parsePygText("")).toBeNull();
  });

  it("un importe ilegible se muestra como guion y una fecha calendario no cambia de día", () => {
    expect(pygOrDash("1450000")).toBe("Gs. 1.450.000");
    expect(pygOrDash("1.5")).toBe("—");
    expect(calendarDateOrDash("2026-12-31")).toBe("31/12/2026");
    expect(calendarDateOrDash(null)).toBe("—");
  });
});

describe("WP-E08c · el cliente del pedido: nombre, mostrador o no legible", () => {
  const customerId = "55555555-5555-4555-a555-555555555555";

  it("con nombre, el nombre; sin cliente, «Mostrador»", () => {
    expect(customerText({ customerId, customerName: "Ana Benítez" })).toBe("Ana Benítez");
    expect(customerText({ customerId: null, customerName: null })).toBe("Mostrador");
  });

  it("con cliente pero sin nombre legible no se confunde con una venta de mostrador", () => {
    expect(customerText({ customerId, customerName: null })).toBe("Cliente (sin datos visibles)");
  });
});
