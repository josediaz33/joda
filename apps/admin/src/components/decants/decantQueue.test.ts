import type { AdminDecantWorkOrder, DecantQueueGroup } from "@joda/contracts";
import { describe, expect, it } from "vitest";
import {
  groupAvailability,
  lotLabel,
  orderCommittedMl,
  pendingOrders,
  requestedBySize,
  startOrders,
} from "./decantQueue";

// WP-E07 · docs/domain-rules.md RN-FRA-02 (reserva = líquido + merma esperada) y
// docs/domain-contracts.md §3.2 (`Quantity`: milésimas exactas, nunca `+` sobre number).

function order(overrides: Partial<AdminDecantWorkOrder>): AdminDecantWorkOrder {
  return {
    id: "aaaaaaaa-0000-4000-a000-000000000001",
    saleOrderLineId: null,
    saleOrderId: null,
    sourceLotId: "11111111-1111-4111-a111-111111111111",
    targetVariantId: "22222222-2222-4222-a222-222222222222",
    qtyUnits: 1,
    mlPerUnit: 10,
    mlExpected: 10,
    wasteExpected: 0.2,
    wasteActual: null,
    status: "pending",
    executedBy: null,
    executedAt: null,
    createdAt: "2026-10-01T12:00:00.000Z",
    createdBy: null,
    ...overrides,
  };
}

function group(overrides: Partial<DecantQueueGroup>): DecantQueueGroup {
  return {
    sourceLotId: "11111111-1111-4111-a111-111111111111",
    sourceLotCode: null,
    openedAt: null,
    onHandMl: 125,
    committedMl: 0,
    orders: [],
    ...overrides,
  };
}

describe("RN-FRA-02 · los mililitros de la cola se calculan en la grilla de milésimas", () => {
  it("el disponible de 10,274 ml menos 10 ml es exactamente 0,274 (con number sería 0,27399999999999913)", () => {
    const { available } = groupAvailability(group({ onHandMl: 10.274, committedMl: 10 }));

    expect(available.value).toBe(0.274);
  });

  it("lo que compromete una orden de 10,274 ml más 0,2 de merma es exactamente 10,474", () => {
    const committed = orderCommittedMl(order({ mlExpected: 10.274, wasteExpected: 0.2 }));

    expect(committed.value).toBe(10.474);
  });

  it("el disponible es negativo cuando la cola pide más de lo que hay", () => {
    const { available } = groupAvailability(group({ onHandMl: 20, committedMl: 30.6 }));

    expect(available.value).toBe(-10.6);
    expect(available.isNegative()).toBe(true);
  });

  it("suma los decants pedidos por tamaño, del más chico al más grande", () => {
    const sizes = requestedBySize(
      group({
        orders: [
          order({ id: "a", mlPerUnit: 10, qtyUnits: 1 }),
          order({ id: "b", mlPerUnit: 5, qtyUnits: 2 }),
          order({ id: "c", mlPerUnit: 5, qtyUnits: 3 }),
        ],
      }),
    );

    expect(sizes).toEqual([
      { mlPerUnit: 5, qtyUnits: 5 },
      { mlPerUnit: 10, qtyUnits: 1 },
    ]);
  });

  it("solo las órdenes pendientes se pueden iniciar todas juntas", () => {
    const pending = pendingOrders(
      group({
        orders: [order({ id: "a", status: "pending" }), order({ id: "b", status: "in_progress" })],
      }),
    );

    expect(pending.map((candidate) => candidate.id)).toEqual(["a"]);
  });
});

describe("RN-EST-03 · iniciar varias órdenes no es atómico", () => {
  it("una falla no corta a las demás y se informa cuál falló", async () => {
    const orders = [order({ id: "a" }), order({ id: "b" }), order({ id: "c" })];
    const boom = new Error("boom");

    const result = await startOrders(orders, async (candidate) => {
      if (candidate.id === "b") throw boom;
    });

    expect(result.started.map((candidate) => candidate.id)).toEqual(["a", "c"]);
    expect(result.failed).toEqual([{ order: orders[1], cause: boom }]);
  });
});

describe("docs/frontend-spec.md §8.6 · nombre del frasco", () => {
  it("usa el código del lote cuando lo hay y el id corto cuando no", () => {
    expect(lotLabel(group({ sourceLotCode: "LAYTON-1" }))).toBe("LAYTON-1");
    expect(lotLabel(group({ sourceLotCode: null }))).toBe("#11111111");
  });
});
