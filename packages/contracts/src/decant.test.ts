import { describe, expect, it } from "vitest";
import {
  executeDecantInput,
  adminDecantAvailabilitySchema,
  adminDecantWorkOrderSchema,
  adminUndeliveredDecantSaleSchema,
  cancelDecantInput,
  cancelDecantOutput,
  decantAvailabilityInput,
  decantBomLineSchema,
  executeDecantOutput,
  listDecantOrdersInput,
  listUndeliveredDecantSalesInput,
  listUndeliveredDecantSalesOutput,
  planDecantInput,
  planDecantOutput,
  publicDecantAvailabilitySchema,
  startDecantInput,
} from "./decant.js";

const ORDER_ID = "11111111-1111-4111-a111-111111111111";
const SALE_ID = "55555555-5555-4555-a555-555555555555";
const SALE_LINE_ID = "22222222-2222-4222-a222-222222222222";
const VARIANT_ID = "33333333-3333-4333-a333-333333333333";
const LOT_ID = "44444444-4444-4444-a444-444444444444";

describe("RN-FRA-01 · planDecantInput — el compromiso exige la línea de venta (WP-C13, WP-C19)", () => {
  const base = { saleOrderLineId: SALE_LINE_ID, targetVariantId: VARIANT_ID, qtyUnits: 2 };

  it("acepta una orden con línea de venta, variante y cantidad", () => {
    expect(() => planDecantInput.parse(base)).not.toThrow();
  });

  it("rechaza una orden sin saleOrderLineId — sin venta, el líquido consumido no tiene a quién cargarle el costo", () => {
    expect(() => planDecantInput.parse({ targetVariantId: VARIANT_ID, qtyUnits: 2 })).toThrow();
  });

  it("rechaza el saleOrderId de antes: la venta se deduce de la línea y no se acepta aparte (decisión de José, 2026-10-07)", () => {
    expect(() =>
      planDecantInput.parse({
        saleOrderId: SALE_LINE_ID,
        targetVariantId: VARIANT_ID,
        qtyUnits: 2,
      }),
    ).toThrow();
    expect(() => planDecantInput.parse({ ...base, saleOrderId: SALE_LINE_ID })).toThrow();
  });

  it("acepta sourceLotId para que el admin elija otro frasco", () => {
    expect(() => planDecantInput.parse({ ...base, sourceLotId: LOT_ID })).not.toThrow();
  });

  it("rechaza qtyUnits en cero", () => {
    expect(() => planDecantInput.parse({ ...base, qtyUnits: 0 })).toThrow();
  });

  it("rechaza qtyUnits con decimales — no existe medio decant", () => {
    expect(() => planDecantInput.parse({ ...base, qtyUnits: 1.5 })).toThrow();
  });

  it("rechaza un campo no declarado (.strict()): los ml esperados los calcula el servidor", () => {
    expect(() => planDecantInput.parse({ ...base, mlExpected: 10 })).toThrow();
  });
});

describe("RN-EST-03 · startDecantInput — pending → in_progress (WP-C13)", () => {
  it("acepta el id de la orden", () => {
    expect(() => startDecantInput.parse({ workOrderId: ORDER_ID })).not.toThrow();
  });

  it("rechaza un campo no declarado (.strict())", () => {
    expect(() => startDecantInput.parse({ workOrderId: ORDER_ID, status: "done" })).toThrow();
  });
});

describe("RN-FRA-03 · executeDecantInput — la merma real es obligatoria (RF-FRA-05)", () => {
  it("rechaza ejecutar sin declarar wasteActual", () => {
    expect(() => executeDecantInput.parse({ workOrderId: ORDER_ID })).toThrow();
  });

  it("acepta una merma real", () => {
    expect(() =>
      executeDecantInput.parse({ workOrderId: ORDER_ID, wasteActual: 0.35 }),
    ).not.toThrow();
  });

  it("acepta cero: declarar que no hubo merma es una declaración, omitirla no", () => {
    expect(() => executeDecantInput.parse({ workOrderId: ORDER_ID, wasteActual: 0 })).not.toThrow();
  });

  it("rechaza una merma negativa", () => {
    expect(() => executeDecantInput.parse({ workOrderId: ORDER_ID, wasteActual: -0.1 })).toThrow();
  });

  it("rechaza una merma con más de 3 decimales — mismo límite que Quantity.ml", () => {
    expect(() =>
      executeDecantInput.parse({ workOrderId: ORDER_ID, wasteActual: 0.3501 }),
    ).toThrow();
  });

  it("rechaza executedBy: el ejecutor sale de la sesión, no del cliente (RF-FRA-02)", () => {
    expect(() =>
      executeDecantInput.parse({ workOrderId: ORDER_ID, wasteActual: 0.35, executedBy: ORDER_ID }),
    ).toThrow();
  });
});

describe("RF-FRA-06 · listDecantOrdersInput — la cola son las órdenes sin ejecutar", () => {
  it("acepta sin filtro", () => {
    expect(() => listDecantOrdersInput.parse({})).not.toThrow();
  });

  it("acepta filtrar por in_progress", () => {
    expect(() => listDecantOrdersInput.parse({ status: "in_progress" })).not.toThrow();
  });

  it("rechaza filtrar por done: una orden ejecutada ya no está pendiente", () => {
    expect(() => listDecantOrdersInput.parse({ status: "done" })).toThrow();
  });
});

describe("RN-FRA-04 · executeDecantOutput — el COGS viaja como string (docs/api-conventions.md §3)", () => {
  const order = {
    id: ORDER_ID,
    saleOrderId: SALE_ID,
    saleOrderLineId: SALE_LINE_ID,
    sourceLotId: LOT_ID,
    targetVariantId: VARIANT_ID,
    qtyUnits: 1,
    mlPerUnit: 10,
    mlExpected: 10,
    wasteExpected: 0.2,
    wasteActual: 0.35,
    status: "done",
    executedBy: SALE_ID,
    executedAt: "2099-01-01T12:00:00.000Z",
    createdAt: "2099-01-01T11:00:00.000Z",
    createdBy: SALE_ID,
  };
  const output = {
    order,
    movements: [],
    cogs: "131210",
    costBreakdown: { liquid: "119720", waste: "4190", supplies: "7300" },
    skippedOptionalComponentIds: [],
    bulkLotDepleted: false,
    residueWriteOff: null,
  };

  it("acepta el COGS en guaraníes como string", () => {
    expect(() => executeDecantOutput.parse(output)).not.toThrow();
  });

  it("rechaza el COGS como number — un número pierde precisión con importes grandes", () => {
    expect(() => executeDecantOutput.parse({ ...output, cogs: 131210 })).toThrow();
  });

  // RN-LOT-04 (WP-C13e): la merma del fondo viaja aparte de los movimientos de la orden.
  const residueWriteOff = {
    id: "9",
    lotId: LOT_ID,
    variantId: VARIANT_ID,
    serialUnitId: null,
    qty: -2.3,
    uom: "ml",
    movementType: "waste",
    totalCostPyg: "27536",
    referenceType: "lot_depletion",
    referenceId: LOT_ID,
    occurredAt: "2099-01-01T12:00:00.000Z",
    createdBy: SALE_ID,
    note: "Fondo no recuperable (RN-LOT-04)",
  };

  it("RN-LOT-04 · acepta el frasco agotado con su merma del fondo, costo como string", () => {
    expect(() =>
      executeDecantOutput.parse({ ...output, bulkLotDepleted: true, residueWriteOff }),
    ).not.toThrow();
    expect(() =>
      executeDecantOutput.parse({
        ...output,
        bulkLotDepleted: true,
        residueWriteOff: { ...residueWriteOff, totalCostPyg: 27536 },
      }),
    ).toThrow();
  });

  it("RN-LOT-04 · el frasco cerrado en cero no trae merma, y no se omiten los campos", () => {
    expect(() =>
      executeDecantOutput.parse({ ...output, bulkLotDepleted: true, residueWriteOff: null }),
    ).not.toThrow();
    expect(() => executeDecantOutput.parse({ ...output, bulkLotDepleted: undefined })).toThrow();
    expect(() => executeDecantOutput.parse({ ...output, residueWriteOff: undefined })).toThrow();
  });
});

// Claves que quien planifica no puede ver (.claude/rules/contracts.md; WP-C19,
// decisión de José del 2026-10-07): el vendedor planifica con
// `inventory.decant:plan` y no tiene `inventory.stock:read`, que es el permiso de los
// costos de lote. La respuesta de `plan` es un esquema propio, sin esas claves.
describe("RN-FRA-02 · la respuesta de plan no trae costos (WP-C19, decisión de José 2026-10-07)", () => {
  const FORBIDDEN = ["cogs", "cost", "landed", "supplier", "margin", "fxrate"];
  const keysOf = (shape: Record<string, unknown>) =>
    Object.keys(shape).map((key) => key.toLowerCase().replaceAll("_", ""));

  it.each([
    ["planDecantOutput", planDecantOutput.shape],
    ["cancelDecantOutput", cancelDecantOutput.shape],
    ["adminDecantWorkOrderSchema", adminDecantWorkOrderSchema.shape],
    ["decantBomLineSchema", decantBomLineSchema.shape],
  ])("%s no tiene ninguna clave prohibida", (_name, shape) => {
    expect(keysOf(shape).filter((key) => FORBIDDEN.some((word) => key.includes(word)))).toEqual([]);
  });

  it("rechaza una respuesta con una clave de costo: el esquema es estricto, no uno opcional", () => {
    const output = {
      order: {
        id: ORDER_ID,
        saleOrderId: SALE_ID,
        saleOrderLineId: SALE_LINE_ID,
        sourceLotId: LOT_ID,
        targetVariantId: VARIANT_ID,
        qtyUnits: 1,
        mlPerUnit: 10,
        mlExpected: 10,
        wasteExpected: 0.2,
        wasteActual: null,
        status: "pending",
        executedBy: null,
        executedAt: null,
        createdAt: "2099-01-01T11:00:00.000Z",
        createdBy: null,
      },
      mlToReserve: 10.2,
      bom: [],
    };
    expect(() => planDecantOutput.parse(output)).not.toThrow();
    expect(() => planDecantOutput.parse({ ...output, unitCostPyg: "11972" })).toThrow();
    expect(() =>
      planDecantOutput.parse({ ...output, order: { ...output.order, cogsPyg: "1" } }),
    ).toThrow();
  });
});

describe("RN-EST-03 · cancelDecantInput y cancelDecantOutput — cancelar una orden de fraccionamiento (WP-C13c)", () => {
  const order = {
    id: ORDER_ID,
    saleOrderId: SALE_ID,
    saleOrderLineId: SALE_LINE_ID,
    sourceLotId: LOT_ID,
    targetVariantId: VARIANT_ID,
    qtyUnits: 1,
    mlPerUnit: 10,
    mlExpected: 10,
    wasteExpected: 0.2,
    wasteActual: null,
    status: "cancelled",
    executedBy: null,
    executedAt: null,
    createdAt: "2099-01-01T11:00:00.000Z",
    createdBy: null,
  };

  it("acepta el id de la orden con su motivo", () => {
    expect(() =>
      cancelDecantInput.parse({ workOrderId: ORDER_ID, reason: "El granel no alcanza" }),
    ).not.toThrow();
  });

  it("el motivo es obligatorio y no puede estar en blanco: una cancelación sin motivo no se audita", () => {
    expect(() => cancelDecantInput.parse({ workOrderId: ORDER_ID })).toThrow();
    expect(() => cancelDecantInput.parse({ workOrderId: ORDER_ID, reason: "   " })).toThrow();
  });

  it("el motivo tiene tope de 500 caracteres", () => {
    expect(() =>
      cancelDecantInput.parse({ workOrderId: ORDER_ID, reason: "x".repeat(501) }),
    ).toThrow();
  });

  it("rechaza un campo no declarado (.strict()): el estado no lo elige el cliente", () => {
    expect(() =>
      cancelDecantInput.parse({ workOrderId: ORDER_ID, reason: "x", status: "cancelled" }),
    ).toThrow();
  });

  it("la respuesta es la orden y cuántas reservas soltó, sin claves de costo", () => {
    expect(() => cancelDecantOutput.parse({ order, reservationsReleased: 4 })).not.toThrow();
    expect(() =>
      cancelDecantOutput.parse({ order, reservationsReleased: 4, cogsPyg: "1" }),
    ).toThrow();
    expect(() => cancelDecantOutput.parse({ order, reservationsReleased: -1 })).toThrow();
  });
});

describe("RN-FRA-06 · disponibilidad bajo pedido: el esquema público es solo el estado (WP-C13d)", () => {
  const FORBIDDEN = ["cogs", "cost", "landed", "supplier", "margin", "fxrate"];
  const normalized = (shape: Record<string, unknown>) =>
    Object.keys(shape).map((key) => key.toLowerCase().replaceAll("_", ""));

  it("decantAvailabilityInput pide solo la variante y es estricto", () => {
    expect(() => decantAvailabilityInput.parse({ variantId: VARIANT_ID })).not.toThrow();
    expect(() => decantAvailabilityInput.parse({})).toThrow();
    expect(() => decantAvailabilityInput.parse({ variantId: VARIANT_ID, lotId: LOT_ID })).toThrow();
  });

  it.each([
    ["publicDecantAvailabilitySchema", publicDecantAvailabilitySchema.shape],
    ["adminDecantAvailabilitySchema", adminDecantAvailabilitySchema.shape],
  ])("%s no tiene ninguna clave prohibida", (_name, shape) => {
    expect(normalized(shape).filter((key) => FORBIDDEN.some((word) => key.includes(word)))).toEqual(
      [],
    );
  });

  it("el esquema público tiene SOLO variantId y state: ninguna cantidad, ni ml, ni qué insumo limita", () => {
    expect(Object.keys(publicDecantAvailabilitySchema.shape).sort()).toEqual([
      "state",
      "variantId",
    ]);
  });

  it("el público rechaza la cantidad exacta aunque venga junto al estado (.strict())", () => {
    const publicOutput = { variantId: VARIANT_ID, state: "last_units" };
    expect(() => publicDecantAvailabilitySchema.parse(publicOutput)).not.toThrow();
    expect(() =>
      publicDecantAvailabilitySchema.parse({ ...publicOutput, availableUnits: 2 }),
    ).toThrow();
    expect(() => publicDecantAvailabilitySchema.parse({ ...publicOutput, state: "2" })).toThrow();
  });

  it("el del personal acepta la cuenta completa y rechaza un campo de costo", () => {
    const output = {
      variantId: VARIANT_ID,
      availableUnits: 11,
      state: "available",
      byLiquid: 11,
      bySupplies: 99,
      limitedBy: "liquid",
      bulkAvailableMl: 114.65,
    };
    expect(() => adminDecantAvailabilitySchema.parse(output)).not.toThrow();
    expect(() =>
      adminDecantAvailabilitySchema.parse({ ...output, bySupplies: null }),
    ).not.toThrow();
    expect(() => adminDecantAvailabilitySchema.parse({ ...output, unitCostPyg: "1" })).toThrow();
    expect(() => adminDecantAvailabilitySchema.parse({ ...output, availableUnits: 1.5 })).toThrow();
  });
});

describe("RN-EST-03 / RN-FRA-03 · ventas cobradas sin entrega: esquema del personal sin costos (WP-C13i)", () => {
  const FORBIDDEN = ["cogs", "cost", "landed", "supplier", "margin", "fxrate"];
  const normalized = (shape: Record<string, unknown>) =>
    Object.keys(shape).map((key) => key.toLowerCase().replaceAll("_", ""));
  const line = {
    saleOrderId: SALE_ID,
    saleCode: "VTA-2026-0001",
    saleOrderLineId: SALE_LINE_ID,
    variantId: VARIANT_ID,
    sku: "LAY-DEC-10",
    productName: "Layton",
    qty: "1",
    uom: "ml",
    cancelledOrders: 1,
    lastCancelledWorkOrderId: ORDER_ID,
  };

  it("adminUndeliveredDecantSaleSchema no tiene ninguna clave prohibida", () => {
    expect(
      normalized(adminUndeliveredDecantSaleSchema.shape).filter((key) =>
        FORBIDDEN.some((word) => key.includes(word)),
      ),
    ).toEqual([]);
  });

  it("la consulta no recibe nada y es estricta", () => {
    expect(() => listUndeliveredDecantSalesInput.parse({})).not.toThrow();
    expect(() => listUndeliveredDecantSalesInput.parse({ tenantId: SALE_ID })).toThrow();
  });

  it("acepta la línea y rechaza una clave de costo, de cliente, de importe o de fecha de cobro: no son del depósito", () => {
    expect(() => listUndeliveredDecantSalesOutput.parse({ lines: [line] })).not.toThrow();
    expect(() => listUndeliveredDecantSalesOutput.parse({ lines: [] })).not.toThrow();
    expect(() =>
      listUndeliveredDecantSalesOutput.parse({ lines: [{ ...line, cogsPyg: "1" }] }),
    ).toThrow();
    for (const extra of [{ customerId: null }, { lineTotalPyg: "245000" }, { confirmedAt: null }]) {
      expect(() =>
        listUndeliveredDecantSalesOutput.parse({ lines: [{ ...line, ...extra }] }),
      ).toThrow();
    }
  });
});
