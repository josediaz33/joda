import { describe, expect, it } from "vitest";
import {
  adminReturnedSerializedUnitSchema,
  adminSerializedUnitSchema,
  createAdjustmentInput,
  createSealedLotInput,
  createSerializedUnitInput,
  listReturnedSerializedUnitsInput,
  listSerializedUnitsInput,
  movementIdSchema,
  openLotInput,
  openLotOutput,
  releaseSerializedUnitInput,
  stockAvailabilitySchema,
} from "./inventory.js";

describe("inventory — movementIdSchema (docs/api-conventions.md §3, bigint identity como string)", () => {
  it("acepta un entero positivo en formato string", () => {
    expect(() => movementIdSchema.parse("42")).not.toThrow();
  });

  it("rechaza un negativo — inventory_movements.id es GENERATED ALWAYS AS IDENTITY, siempre positivo", () => {
    expect(() => movementIdSchema.parse("-1")).toThrow();
  });

  it("rechaza un number crudo — tiene que viajar como string (bigint no sobrevive JSON.stringify)", () => {
    expect(() => movementIdSchema.parse(42)).toThrow();
  });
});

describe("inventory — createAdjustmentInput (RF-INV-04, motivo obligatorio)", () => {
  const base = { lotId: "11111111-1111-4111-a111-111111111111" };

  it("qty en cero se rechaza — un ajuste sin cambio no es un ajuste", () => {
    expect(() => createAdjustmentInput.parse({ ...base, qty: 0, reason: "recuento" })).toThrow();
  });

  it("reason vacío se rechaza — el motivo es obligatorio", () => {
    expect(() => createAdjustmentInput.parse({ ...base, qty: -5, reason: "" })).toThrow();
  });

  it("reason con solo espacios se rechaza — .trim() antes de min(1)", () => {
    expect(() => createAdjustmentInput.parse({ ...base, qty: -5, reason: "   " })).toThrow();
  });

  it("un campo no declarado se rechaza (.strict())", () => {
    expect(() =>
      createAdjustmentInput.parse({ ...base, qty: -5, reason: "rotura", uom: "ml" }),
    ).toThrow();
  });

  it("qty negativo con motivo no vacío se acepta", () => {
    expect(() =>
      createAdjustmentInput.parse({ ...base, qty: -5, reason: "rotura en depósito" }),
    ).not.toThrow();
  });

  it("qty positivo (recuento halló más stock) se acepta", () => {
    expect(() =>
      createAdjustmentInput.parse({ ...base, qty: 3, reason: "conteo físico" }),
    ).not.toThrow();
  });

  it("qty con más de 3 decimales se rechaza — mismo límite que Quantity.ml", () => {
    expect(() =>
      createAdjustmentInput.parse({ ...base, qty: -12.5001, reason: "rotura" }),
    ).toThrow();
  });

  it("qty con exactamente 3 decimales se acepta", () => {
    expect(() =>
      createAdjustmentInput.parse({ ...base, qty: -12.501, reason: "rotura" }),
    ).not.toThrow();
  });
});

describe("inventory — openLotInput (RF-INV-08, RN-LOT-02: solo el lote sellado, el resto lo deriva el servidor)", () => {
  const lotId = "11111111-1111-4111-a111-111111111111";

  it("acepta un lotId uuid", () => {
    expect(() => openLotInput.parse({ lotId })).not.toThrow();
  });

  it("rechaza un lotId que no es uuid", () => {
    expect(() => openLotInput.parse({ lotId: "no-es-un-uuid" })).toThrow();
  });

  it("rechaza el volumen o el granel de destino: los deriva el servidor, aceptarlos del cliente permitiría abrir contra el granel de otro producto (.strict())", () => {
    expect(() => openLotInput.parse({ lotId, nominalVolumeMl: 125 })).toThrow();
    expect(() => openLotInput.parse({ lotId, bulkVariantId: lotId })).toThrow();
  });
});

describe("inventory — openLotOutput (RN-LOT-02, caso borde 21: sourceLot nulo cuando no hubo separación)", () => {
  const id = "11111111-1111-4111-a111-111111111111";
  const lot = {
    id,
    variantId: id,
    lotCode: null,
    batchCode: null,
    parentLotId: null,
    status: "open_for_decant",
    uom: "unit",
    qtyInitial: 1,
    onHand: 0,
    unitCost: { minor: "19000", currency: "USD" },
    fxRateToPyg: 7300,
    landedCostPyg: "1496500",
    unitLandedCostPyg: "1496500",
    manufacturedAt: null,
    expiryAt: null,
    openedAt: "2026-03-10T12:00:00.000Z",
    receivedAt: "2026-03-01T12:00:00.000Z",
  };

  it("acepta la apertura directa, sin lote de origen separado", () => {
    expect(() =>
      openLotOutput.parse({ sourceLot: null, openedSealedLot: lot, bulkLot: lot, movements: [] }),
    ).not.toThrow();
  });

  it("acepta la apertura con separación, con el lote original", () => {
    expect(() =>
      openLotOutput.parse({ sourceLot: lot, openedSealedLot: lot, bulkLot: lot, movements: [] }),
    ).not.toThrow();
  });

  it("rechaza una respuesta sin el granel creado", () => {
    expect(() =>
      openLotOutput.parse({ sourceLot: null, openedSealedLot: lot, movements: [] }),
    ).toThrow();
  });
});

describe("inventory — createSerializedUnitInput (RF-INV-10, RN-SER-01/04)", () => {
  const lotId = "11111111-1111-4111-a111-111111111111";

  it("acepta lote y número de serie, con garantía y notas opcionales", () => {
    expect(() => createSerializedUnitInput.parse({ lotId, serialNumber: "SN-001" })).not.toThrow();
    expect(() =>
      createSerializedUnitInput.parse({
        lotId,
        serialNumber: "SN-001",
        warrantyUntil: "2028-03-10",
        notes: "caja original",
      }),
    ).not.toThrow();
  });

  it("recorta los espacios del número de serie antes de validarlo", () => {
    expect(
      createSerializedUnitInput.parse({ lotId, serialNumber: "  SN-001  " }).serialNumber,
    ).toBe("SN-001");
  });

  it("rechaza un número de serie vacío o de solo espacios", () => {
    expect(() => createSerializedUnitInput.parse({ lotId, serialNumber: "" })).toThrow();
    expect(() => createSerializedUnitInput.parse({ lotId, serialNumber: "   " })).toThrow();
  });

  it("rechaza una garantía que no es una fecha AAAA-MM-DD", () => {
    expect(() =>
      createSerializedUnitInput.parse({
        lotId,
        serialNumber: "SN-001",
        warrantyUntil: "10/03/2028",
      }),
    ).toThrow();
  });

  it("rechaza variantId: la variante la deriva el servidor del lote, no se acepta del cliente (.strict())", () => {
    expect(() =>
      createSerializedUnitInput.parse({ lotId, serialNumber: "SN-001", variantId: lotId }),
    ).toThrow();
  });
});

describe("inventory — listSerializedUnitsInput (RF-INV-10: se consulta por serie, lote o variante)", () => {
  const id = "11111111-1111-4111-a111-111111111111";

  it("acepta exactamente uno de serialNumber, lotId o variantId", () => {
    expect(() => listSerializedUnitsInput.parse({ serialNumber: "SN-001" })).not.toThrow();
    expect(() => listSerializedUnitsInput.parse({ lotId: id })).not.toThrow();
    expect(() =>
      listSerializedUnitsInput.parse({ variantId: id, status: "available" }),
    ).not.toThrow();
  });

  it("rechaza no indicar ninguno: sería un listado de todas las unidades del tenant", () => {
    expect(() => listSerializedUnitsInput.parse({})).toThrow();
    expect(() => listSerializedUnitsInput.parse({ status: "sold" })).toThrow();
  });

  it("rechaza indicar dos: es ambiguo", () => {
    expect(() => listSerializedUnitsInput.parse({ lotId: id, variantId: id })).toThrow();
  });
});

describe("inventory — adminSerializedUnitSchema (sin claves de costo)", () => {
  it("solo expone los campos de la unidad, ninguno de costo, proveedor ni margen", () => {
    expect(Object.keys(adminSerializedUnitSchema.shape).sort()).toEqual([
      "createdAt",
      "id",
      "lotId",
      "notes",
      "serialNumber",
      "soldOrderLineId",
      "status",
      "variantId",
      "warrantyUntil",
    ]);
  });
});

describe("inventory — releaseSerializedUnitInput (caso borde 14, RN-SER-05)", () => {
  const serialUnitId = "11111111-1111-4111-a111-111111111111";

  it.each(["available", "quarantine", "damaged", "refurbished"])(
    "acepta el destino %s con su motivo",
    (destination) => {
      expect(() =>
        releaseSerializedUnitInput.parse({ serialUnitId, destination, reason: "Revisado" }),
      ).not.toThrow();
    },
  );

  it.each(["sold", "reserved", "returned", "depleted", ""])(
    "rechaza el destino %s: no es un resultado de inspección",
    (destination) => {
      expect(() =>
        releaseSerializedUnitInput.parse({ serialUnitId, destination, reason: "Revisado" }),
      ).toThrow();
    },
  );

  it("el motivo es obligatorio: ni ausente, ni vacío, ni de solo espacios, ni de más de 500 caracteres", () => {
    expect(() =>
      releaseSerializedUnitInput.parse({ serialUnitId, destination: "available" }),
    ).toThrow();
    expect(() =>
      releaseSerializedUnitInput.parse({ serialUnitId, destination: "available", reason: "   " }),
    ).toThrow();
    expect(() =>
      releaseSerializedUnitInput.parse({
        serialUnitId,
        destination: "available",
        reason: "x".repeat(501),
      }),
    ).toThrow();
  });

  it("rechaza claves de más: ni lotId ni status ni variantId (.strict())", () => {
    for (const extra of [
      { lotId: serialUnitId },
      { status: "available" },
      { variantId: serialUnitId },
    ]) {
      expect(() =>
        releaseSerializedUnitInput.parse({
          serialUnitId,
          destination: "available",
          reason: "Revisado",
          ...extra,
        }),
      ).toThrow();
    }
  });
});

describe("inventory — stockAvailabilitySchema (RF-INV-03, RN-SER-05: lo retenido se informa aparte)", () => {
  const base = {
    variantId: "11111111-1111-4111-a111-111111111111",
    onHand: 3,
    reserved: 0,
    held: 1,
    available: 2,
  };

  it("acepta el saldo físico, lo reservado, lo retenido y el disponible", () => {
    expect(() => stockAvailabilitySchema.parse(base)).not.toThrow();
  });

  it("exige held y rechaza claves de más (.strict()): ningún costo viaja en esta respuesta", () => {
    expect(() =>
      stockAvailabilitySchema.parse({
        variantId: base.variantId,
        onHand: 3,
        reserved: 0,
        available: 2,
      }),
    ).toThrow();
    expect(() => stockAvailabilitySchema.parse({ ...base, totalCostPyg: "1" })).toThrow();
  });
});

describe("inventory — createSealedLotInput (caso borde 22, WP-C11b: el costo no se declara)", () => {
  const base = {
    openedLotId: "11111111-1111-4111-a111-111111111111",
    qty: 1,
    reason: "Se abrió el frasco equivocado",
  };

  it("acepta el lote abierto por error, frascos enteros y un motivo", () => {
    expect(() => createSealedLotInput.parse(base)).not.toThrow();
  });

  it("el motivo es obligatorio: vacío o solo espacios se rechaza", () => {
    expect(() => createSealedLotInput.parse({ ...base, reason: "" })).toThrow();
    expect(() => createSealedLotInput.parse({ ...base, reason: "   " })).toThrow();
  });

  it("la cantidad son frascos enteros y positivos: cero, negativa y decimales se rechazan", () => {
    expect(() => createSealedLotInput.parse({ ...base, qty: 0 })).toThrow();
    expect(() => createSealedLotInput.parse({ ...base, qty: -1 })).toThrow();
    expect(() => createSealedLotInput.parse({ ...base, qty: 1.5 })).toThrow();
  });

  it("no acepta costo, variante, uom ni estado del cliente (.strict())", () => {
    for (const extra of [
      { unitLandedCostPyg: "1" },
      { variantId: "11111111-1111-4111-a111-111111111112" },
      { uom: "ml" },
      { status: "available" },
      { createdBy: "11111111-1111-4111-a111-111111111113" },
    ]) {
      expect(() => createSealedLotInput.parse({ ...base, ...extra })).toThrow();
    }
  });
});

describe("inventory — cola de inspección de unidades devueltas (WP-E08b, RN-SER-05)", () => {
  it("listReturnedSerializedUnitsInput no pide serie, lote ni variante: la lista ya está acotada a returned", () => {
    expect(() => listReturnedSerializedUnitsInput.parse({})).not.toThrow();
    expect(() =>
      listReturnedSerializedUnitsInput.parse({ limit: 50, cursor: "abc" }),
    ).not.toThrow();
  });

  it("rechaza claves de más, incluido otro estado (.strict()): la cola es solo de returned", () => {
    expect(() => listReturnedSerializedUnitsInput.parse({ status: "sold" })).toThrow();
    expect(() =>
      listReturnedSerializedUnitsInput.parse({ variantId: "11111111-1111-4111-a111-111111111111" }),
    ).toThrow();
  });

  it("adminReturnedSerializedUnitSchema solo expone la serie, el lote y el pedido anulado: ninguna clave de costo, precio ni proveedor", () => {
    expect(Object.keys(adminReturnedSerializedUnitSchema.shape).sort()).toEqual([
      "id",
      "lotCode",
      "lotId",
      "productName",
      "returnedAt",
      "returnedOrderCode",
      "returnedOrderId",
      "serialNumber",
      "sku",
      "variantId",
    ]);
  });
});
