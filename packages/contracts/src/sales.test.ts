import { describe, expect, it } from "vitest";
import {
  confirmSaleOrderInput,
  listAvailableSerialUnitsInput,
  listAvailableSerialUnitsOutput,
  listSaleOrdersInput,
  saleCustomerOptionSchema,
  saleSerialUnitOptionSchema,
  searchSaleCustomersInput,
  searchSaleCustomersOutput,
  listSalesChannelsOutput,
  createSaleOrderInput,
  refundSaleOrderInput,
  saleOrderLineSchema,
  saleOrderReservationSchema,
  saleOrderSchema,
  saleOrderTransitionSchema,
  salesChannelSchema,
  transitionSaleOrderInput,
} from "./sales.js";

const VARIANT = "77777777-7777-4777-a777-777777777781";
const CHANNEL = "66666666-6666-4666-a666-666666666681";
const order = { channelId: CHANNEL, lines: [{ variantId: VARIANT, qty: "2" }] };

describe("docs/api-conventions.md §3 · contrato de entrada de ventas", () => {
  it("acepta un pedido mínimo, con descuento, cliente y total esperado", () => {
    expect(createSaleOrderInput.safeParse(order).success).toBe(true);
    expect(
      createSaleOrderInput.safeParse({
        ...order,
        customerId: "55555555-5555-4555-a555-555555555581",
        discountPyg: "15000",
        totalPyg: "485000",
        notes: "Retira el viernes",
      }).success,
    ).toBe(true);
  });

  it("rechaza atributos ajenos: el precio de la línea, el estado y el costo no los fija el cliente", () => {
    expect(
      createSaleOrderInput.safeParse({
        ...order,
        lines: [{ variantId: VARIANT, qty: "2", unitPricePyg: "1" }],
      }).success,
    ).toBe(false);
    expect(createSaleOrderInput.safeParse({ ...order, status: "paid" }).success).toBe(false);
    expect(createSaleOrderInput.safeParse({ ...order, cogsPyg: "0" }).success).toBe(false);
    expect(createSaleOrderInput.safeParse({ ...order, shippingPyg: "0" }).success).toBe(false);
  });

  it("rechaza importes numéricos, negativos o con ceros a la izquierda: el dinero viaja como string de enteros", () => {
    expect(createSaleOrderInput.safeParse({ ...order, discountPyg: 15000 }).success).toBe(false);
    expect(createSaleOrderInput.safeParse({ ...order, discountPyg: "-1" }).success).toBe(false);
    expect(createSaleOrderInput.safeParse({ ...order, totalPyg: "0485000" }).success).toBe(false);
    expect(createSaleOrderInput.safeParse({ ...order, totalPyg: "1500.5" }).success).toBe(false);
  });

  it("rechaza cantidades que no son un entero positivo de hasta seis dígitos", () => {
    const withQty = (qty: string) => ({ ...order, lines: [{ variantId: VARIANT, qty }] });

    expect(createSaleOrderInput.safeParse(withQty("999999")).success).toBe(true);
    expect(createSaleOrderInput.safeParse(withQty("0")).success).toBe(false);
    expect(createSaleOrderInput.safeParse(withQty("1.5")).success).toBe(false);
    expect(createSaleOrderInput.safeParse(withQty("1000000")).success).toBe(false);
    expect(createSaleOrderInput.safeParse(withQty("-1")).success).toBe(false);
  });

  it("exige entre una y cien líneas", () => {
    const manyLines = Array.from({ length: 101 }, () => ({ variantId: VARIANT, qty: "1" }));

    expect(createSaleOrderInput.safeParse({ ...order, lines: [] }).success).toBe(false);
    expect(createSaleOrderInput.safeParse({ ...order, lines: manyLines }).success).toBe(false);
    expect(createSaleOrderInput.safeParse({ ...order, lines: manyLines.slice(1) }).success).toBe(
      true,
    );
  });

  it("limita el largo de las notas y del motivo de una transición", () => {
    expect(createSaleOrderInput.safeParse({ ...order, notes: "a".repeat(1000) }).success).toBe(
      true,
    );
    expect(createSaleOrderInput.safeParse({ ...order, notes: "a".repeat(1001) }).success).toBe(
      false,
    );
    const id = "33333333-3333-4333-a333-333333333381";
    expect(
      transitionSaleOrderInput.safeParse({ id, toStatus: "cancelled", reason: "a".repeat(500) })
        .success,
    ).toBe(true);
    expect(
      transitionSaleOrderInput.safeParse({ id, toStatus: "cancelled", reason: "a".repeat(501) })
        .success,
    ).toBe(false);
  });

  it("la unidad serializada es opcional y se rechaza si no es un uuid", () => {
    const withSerial = (serialUnitId: string | null) => ({
      ...order,
      lines: [{ variantId: VARIANT, qty: "1", serialUnitId }],
    });

    expect(
      createSaleOrderInput.safeParse(withSerial("44444444-4444-4444-a444-444444444481")).success,
    ).toBe(true);
    expect(createSaleOrderInput.safeParse(withSerial(null)).success).toBe(true);
    expect(createSaleOrderInput.safeParse(withSerial("no-es-uuid")).success).toBe(false);
  });
});

describe("RN-EST-02 · solo se piden por la API las transiciones que no tocan inventario ni cobro", () => {
  const id = "33333333-3333-4333-a333-333333333381";

  it("acepta pasar a espera de pago y cancelar", () => {
    expect(transitionSaleOrderInput.safeParse({ id, toStatus: "awaiting_payment" }).success).toBe(
      true,
    );
    expect(
      transitionSaleOrderInput.safeParse({ id, toStatus: "cancelled", reason: "Se arrepintió" })
        .success,
    ).toBe(true);
  });

  it("rechaza cobrar, preparar o devolver: son de otros WP", () => {
    expect(transitionSaleOrderInput.safeParse({ id, toStatus: "paid" }).success).toBe(false);
    expect(transitionSaleOrderInput.safeParse({ id, toStatus: "refunded" }).success).toBe(false);
    expect(transitionSaleOrderInput.safeParse({ id, toStatus: "draft" }).success).toBe(false);
  });
});

describe("RF-VTA-05 · confirmSaleOrderInput — confirmar el pago es un procedimiento propio (WP-C19)", () => {
  const id = "33333333-3333-4333-a333-333333333382";

  it("acepta el id del pedido, con un motivo opcional", () => {
    expect(confirmSaleOrderInput.safeParse({ id }).success).toBe(true);
    expect(confirmSaleOrderInput.safeParse({ id, reason: "Transferencia SIPAP" }).success).toBe(
      true,
    );
  });

  it("rechaza lo que el cliente no decide: el estado, el costo de lo vendido y las unidades a consumir", () => {
    for (const extra of [
      { toStatus: "paid" },
      { cogsPyg: "1" },
      { lines: [] },
      { serialUnitId: id },
    ]) {
      expect(confirmSaleOrderInput.safeParse({ id, ...extra }).success).toBe(false);
    }
  });

  it("exige un uuid y limita el largo del motivo", () => {
    expect(confirmSaleOrderInput.safeParse({ id: "no-es-uuid" }).success).toBe(false);
    expect(confirmSaleOrderInput.safeParse({ id, reason: "x".repeat(501) }).success).toBe(false);
    expect(confirmSaleOrderInput.safeParse({ id, reason: "   " }).success).toBe(false);
  });
});

// Claves que un vendedor no puede ver (`.claude/rules/contracts.md`; 0037, WP-B11f):
// `sales.order:read` no incluye costos y `sale_orders.cogs_pyg` es costo.
describe("docs/api-conventions.md §7 · el pedido que lee el vendedor no trae el costo de lo vendido", () => {
  const FORBIDDEN = ["cogs", "cost", "landed", "supplier", "margin", "fxrate"];
  const keysOf = (shape: Record<string, unknown>) =>
    Object.keys(shape).map((key) => key.toLowerCase().replaceAll("_", ""));

  it.each([
    ["saleOrderSchema", saleOrderSchema.shape],
    ["saleOrderLineSchema", saleOrderLineSchema.shape],
    ["saleOrderTransitionSchema", saleOrderTransitionSchema.shape],
    ["saleOrderReservationSchema", saleOrderReservationSchema.shape],
  ])("%s no tiene ninguna clave prohibida", (_name, shape) => {
    expect(keysOf(shape).filter((key) => FORBIDDEN.some((word) => key.includes(word)))).toEqual([]);
  });
});

describe("RN-RES-06 · la reserva que sale en el pedido", () => {
  const reservation = {
    id: "22222222-2222-4222-a222-222222222281",
    variantId: VARIANT,
    serialUnitId: null,
    qty: "2",
    reason: "order_pending_payment",
    expiresAt: "2026-10-31T15:00:00.000Z",
    releasedAt: null,
  };

  it("acepta una reserva por variante y una por unidad serializada, vivas o liberadas", () => {
    expect(saleOrderReservationSchema.safeParse(reservation).success).toBe(true);
    expect(
      saleOrderReservationSchema.safeParse({
        ...reservation,
        serialUnitId: "44444444-4444-4444-a444-444444444481",
        qty: "1",
        releasedAt: "2026-10-30T15:00:00.000Z",
      }).success,
    ).toBe(true);
  });

  it("rechaza atributos ajenos y motivos que no existen: el costo de lo reservado no es parte de la reserva", () => {
    expect(saleOrderReservationSchema.safeParse({ ...reservation, costPyg: "1" }).success).toBe(
      false,
    );
    expect(saleOrderReservationSchema.safeParse({ ...reservation, reason: "regalo" }).success).toBe(
      false,
    );
  });
});

describe("RF-VTA-09 · refundSaleOrderInput — anular una venta cobrada es un procedimiento propio (WP-C21)", () => {
  const id = "33333333-3333-4333-a333-333333333391";

  it("acepta el id del pedido y un motivo", () => {
    expect(refundSaleOrderInput.safeParse({ id, reason: "Error de carga" }).success).toBe(true);
  });

  it("exige un motivo: una anulación sin motivo no se puede auditar", () => {
    expect(refundSaleOrderInput.safeParse({ id }).success).toBe(false);
    expect(refundSaleOrderInput.safeParse({ id, reason: "   " }).success).toBe(false);
    expect(refundSaleOrderInput.safeParse({ id, reason: null }).success).toBe(false);
  });

  it("rechaza lo que el cliente no decide: el estado, el costo, los movimientos y el monto", () => {
    for (const extra of [
      { toStatus: "refunded" },
      { cogsPyg: "1" },
      { movementIds: [] },
      { amountPyg: "1000" },
    ]) {
      expect(refundSaleOrderInput.safeParse({ id, reason: "x", ...extra }).success).toBe(false);
    }
  });

  it("exige un uuid y limita el largo del motivo", () => {
    expect(refundSaleOrderInput.safeParse({ id: "no-es-uuid", reason: "x" }).success).toBe(false);
    expect(refundSaleOrderInput.safeParse({ id, reason: "x".repeat(501) }).success).toBe(false);
  });
});

describe("WP-C17b · el canal de venta que lee el admin", () => {
  const channel = {
    id: CHANNEL,
    code: "presencial",
    name: "Presencial",
    stockPolicy: "shared",
    isActive: true,
  };

  it("acepta un canal y la lista, sin paginar", () => {
    expect(salesChannelSchema.safeParse(channel).success).toBe(true);
    expect(listSalesChannelsOutput.safeParse({ items: [channel] }).success).toBe(true);
    expect(listSalesChannelsOutput.safeParse({ items: [] }).success).toBe(true);
  });

  it("rechaza atributos ajenos: ni la política de precios ni el tenant salen en el DTO", () => {
    expect(salesChannelSchema.safeParse({ ...channel, pricePolicy: {} }).success).toBe(false);
    expect(salesChannelSchema.safeParse({ ...channel, tenantId: CHANNEL }).success).toBe(false);
    expect(listSalesChannelsOutput.safeParse({ items: [], nextCursor: null }).success).toBe(false);
  });

  it("rechaza una política de stock desconocida", () => {
    expect(salesChannelSchema.safeParse({ ...channel, stockPolicy: "other" }).success).toBe(false);
  });
});

// WP-E08c. Quien arma el pedido (el vendedor, con `sales.order:write` y sin
// `inventory.stock:read`) elige el cliente y el reloj con lecturas propias. Su
// esquema no es el administrativo de inventario: sin costo, sin lote (el lote
// lleva el costo puesto) y sin la línea de venta.
describe("docs/api-conventions.md §7 · lo que lee quien arma el pedido no trae costos ni lote (WP-E08c)", () => {
  const FORBIDDEN = ["cogs", "cost", "landed", "supplier", "margin", "fxrate", "lot"];
  const keysOf = (shape: Record<string, unknown>) =>
    Object.keys(shape).map((key) => key.toLowerCase().replaceAll("_", ""));

  it.each([
    ["saleCustomerOptionSchema", saleCustomerOptionSchema.shape],
    ["saleSerialUnitOptionSchema", saleSerialUnitOptionSchema.shape],
    ["searchSaleCustomersOutput", searchSaleCustomersOutput.shape],
    ["listAvailableSerialUnitsOutput", listAvailableSerialUnitsOutput.shape],
  ])("%s no tiene ninguna clave prohibida", (_name, shape) => {
    expect(keysOf(shape).filter((key) => FORBIDDEN.some((word) => key.includes(word)))).toEqual([]);
  });

  const unit = {
    id: "44444444-4444-4444-a444-444444444481",
    serialNumber: "F91W-0001",
    warrantyUntil: "2027-12-31",
  };

  it("la unidad es un esquema estricto: el lote, el estado o un costo no entran", () => {
    expect(saleSerialUnitOptionSchema.safeParse(unit).success).toBe(true);
    expect(
      saleSerialUnitOptionSchema.safeParse({
        ...unit,
        lotId: "11111111-1111-4111-a111-111111111181",
      }).success,
    ).toBe(false);
    expect(saleSerialUnitOptionSchema.safeParse({ ...unit, status: "available" }).success).toBe(
      false,
    );
    expect(saleSerialUnitOptionSchema.safeParse({ ...unit, unitCostPyg: "1" }).success).toBe(false);
  });

  it("el cliente es un esquema estricto: el correo y el teléfono no salen", () => {
    const customer = {
      id: "55555555-5555-4555-a555-555555555581",
      fullName: "Ana Benítez",
      docType: "CI",
      docNumber: "1234567",
    };
    expect(saleCustomerOptionSchema.safeParse(customer).success).toBe(true);
    expect(saleCustomerOptionSchema.safeParse({ ...customer, email: "a@b.py" }).success).toBe(
      false,
    );
    expect(saleCustomerOptionSchema.safeParse({ ...customer, phone: "0985" }).success).toBe(false);
  });
});

describe("docs/api-conventions.md §3 · entradas de las lecturas de quien arma el pedido (WP-E08c)", () => {
  it("la búsqueda de clientes pide de 2 a 100 caracteres (sin contar espacios) y hasta 20 resultados", () => {
    expect(searchSaleCustomersInput.safeParse({ query: "an" }).success).toBe(true);
    expect(searchSaleCustomersInput.safeParse({ query: " a " }).success).toBe(false);
    expect(searchSaleCustomersInput.safeParse({ query: "a".repeat(101) }).success).toBe(false);
    expect(searchSaleCustomersInput.safeParse({ query: "ana", limit: 21 }).success).toBe(false);
    expect(searchSaleCustomersInput.safeParse({ query: "ana", tenantId: "x" }).success).toBe(false);
  });

  it("las unidades disponibles se piden por variante, y solo por variante", () => {
    const variantId = "77777777-7777-4777-a777-777777777781";
    expect(listAvailableSerialUnitsInput.safeParse({ variantId }).success).toBe(true);
    expect(listAvailableSerialUnitsInput.safeParse({}).success).toBe(false);
    expect(listAvailableSerialUnitsInput.safeParse({ variantId: "no-uuid" }).success).toBe(false);
    expect(listAvailableSerialUnitsInput.safeParse({ variantId, status: "returned" }).success).toBe(
      false,
    );
  });

  it("la lista de pedidos acepta de 1 a 200 ids, todos uuid", () => {
    const id = "33333333-3333-4333-a333-333333333381";
    expect(listSaleOrdersInput.safeParse({ ids: [id] }).success).toBe(true);
    expect(listSaleOrdersInput.safeParse({ ids: [] }).success).toBe(false);
    expect(listSaleOrdersInput.safeParse({ ids: ["x"] }).success).toBe(false);
    expect(
      listSaleOrdersInput.safeParse({ ids: Array.from({ length: 201 }, () => id) }).success,
    ).toBe(false);
  });
});
