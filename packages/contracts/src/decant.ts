// Esquemas del módulo de fraccionamiento (WP-C13, RF-FRA-01…06,
// docs/domain-rules.md RN-FRA, ADR-010). Admin únicamente: una orden habla de
// granel y de insumos y su ejecución devuelve el COGS, que jamás sale en un
// DTO público (.claude/rules/contracts.md).
//
// El decant tiene DOS momentos y son dos mutaciones, no una (RN-FRA-01):
// `plan` (el compromiso: crea la orden `pending`, sin consumir nada) y
// `execute` (alguien llena el vial: movimientos definitivos con la merma
// REAL). Entre las dos, `start` (pending → in_progress, RN-EST-03).
import { z } from "zod";
import { uomSchema } from "./catalog.js";
import { adminMovementSchema } from "./inventory.js";
import { idSchema } from "./shared/id.js";
import { pygAmountSchema } from "./shared/money.js";

// Mismos cuatro valores que el `CREATE TYPE decant_wo_status` de
// packages/db/migrations/0001_foundation.sql y que `DecantWoStatus` de
// packages/domain/src/decant/workOrder.ts.
export const decantWorkOrderStatusSchema = z.enum(["pending", "in_progress", "done", "cancelled"]);
export type DecantWorkOrderStatus = z.infer<typeof decantWorkOrderStatusSchema>;

export const adminDecantWorkOrderSchema = z
  .object({
    id: idSchema,
    // Nullable en la base (una orden de antes de C19, o una de producción para
    // stock, RF-FRA-10); `plan` la exige siempre, por la línea de venta: sin
    // venta, el líquido que se consume no tiene a quién cargarle el costo.
    saleOrderId: idSchema.nullable(),
    // La línea de venta que originó la orden (WP-B18, WP-C19): una orden activa por línea.
    saleOrderLineId: idSchema.nullable(),
    sourceLotId: idSchema,
    targetVariantId: idSchema,
    qtyUnits: z.number().int().positive(),
    mlPerUnit: z.number().positive(),
    mlExpected: z.number().positive(),
    wasteExpected: z.number().nonnegative(),
    wasteActual: z.number().nonnegative().nullable(),
    status: decantWorkOrderStatusSchema,
    executedBy: idSchema.nullable(),
    executedAt: z.string().nullable(),
    createdAt: z.string(),
    createdBy: idSchema.nullable(),
  })
  .strict();
export type AdminDecantWorkOrder = z.infer<typeof adminDecantWorkOrderSchema>;

// `Quantity.ml` (packages/domain/src/shared/quantity.ts) admite hasta 3
// decimales: este `.refine()` adelanta ese límite acá para un 400 claro en
// vez de dejar que el service golpee contra la excepción de dominio (mismo
// criterio que `createAdjustmentInput` en inventory.ts).
const ML_SCALE = 1000;
const ML_SCALE_EPSILON = 1e-9;

// ---------------------------------------------------------------------
// Planificación — RF-FRA-01, RN-FRA-02. `saleOrderLineId` es OBLIGATORIO (WP-C19,
// decisión de José del 2026-10-07): la orden nace de una línea de venta y la
// venta se deduce de la línea. Sin una venta que se lleve el costo ni un lote
// de decant que reciba el líquido, la ejecución consumiría granel, merma e
// insumos "a ningún lado". Producir para stock (RF-FRA-10) es otro flujo y
// necesita el movimiento `decant_yield`.
//
// El granel de origen lo elige el servidor: el lote `bulk` en
// `open_for_decant` de apertura más antigua que alcance para la orden
// completa. `sourceLotId` es opcional para que el admin elija otro; nunca se
// abre un frasco desde acá.
// ---------------------------------------------------------------------
export const planDecantInput = z
  .object({
    saleOrderLineId: idSchema,
    targetVariantId: idSchema,
    qtyUnits: z.number().int().positive(),
    sourceLotId: idSchema.optional(),
  })
  .strict();
export type PlanDecantInput = z.infer<typeof planDecantInput>;

export const decantBomLineSchema = z
  .object({
    componentVariantId: idSchema,
    qty: z.number().positive(),
    uom: uomSchema,
    isOptional: z.boolean(),
  })
  .strict();
export type DecantBomLine = z.infer<typeof decantBomLineSchema>;

export const planDecantOutput = z
  .object({
    order: adminDecantWorkOrderSchema,
    // Lo que la orden compromete del granel: líquido más merma esperada
    // (RN-FRA-02), reservado atado al lote (WP-C18b). Sin costos: lo lee el
    // vendedor (`inventory.decant:plan`, WP-C19) y no tiene permiso para verlos.
    mlToReserve: z.number().positive(),
    bom: z.array(decantBomLineSchema),
  })
  .strict();
export type PlanDecantOutput = z.infer<typeof planDecantOutput>;

// ---------------------------------------------------------------------
// Inicio — RN-EST-03, pending → in_progress. Evita que dos personas tomen la
// misma orden y deja la orden `in_progress` si la ejecución falla (caso borde
// 2): el rollback de una sola transacción ya la deja ahí.
// ---------------------------------------------------------------------
export const startDecantInput = z.object({ workOrderId: idSchema }).strict();
export type StartDecantInput = z.infer<typeof startDecantInput>;

// ---------------------------------------------------------------------
// Cancelación — RN-EST-03, WP-C13c. Desde `pending` e `in_progress`; una `done`
// no se cancela (sus movimientos ya están en el ledger y el líquido fraccionado
// no vuelve a granel, caso borde 13). Suelta todo lo que la orden reservó
// (RN-FRA-03). El motivo es OBLIGATORIO (decisión provisional): cancelar una
// orden en curso es la salida de un fraccionamiento que no se puede ejecutar y
// sin motivo no se puede auditar. La respuesta no trae costos: la lee quien
// tiene `inventory.decant:plan`, que puede no leer el ledger.
// ---------------------------------------------------------------------
export const cancelDecantInput = z
  .object({
    workOrderId: idSchema,
    reason: z.string().trim().min(1).max(500),
  })
  .strict();
export type CancelDecantInput = z.infer<typeof cancelDecantInput>;

export const cancelDecantOutput = z
  .object({
    order: adminDecantWorkOrderSchema,
    // Cuántas reservas (granel e insumos) se soltaron; 0 si ya habían vencido o se habían liberado.
    reservationsReleased: z.number().int().nonnegative(),
  })
  .strict();
export type CancelDecantOutput = z.infer<typeof cancelDecantOutput>;

// ---------------------------------------------------------------------
// Ejecución — RF-FRA-02, RF-FRA-05, RN-FRA-03. `wasteActual` es OBLIGATORIO:
// sin la merma real la orden no pasa a `done`. Cero es una declaración válida
// (el `CHECK` de la base admite `waste_actual >= 0`); lo que no se admite es
// no declararla. El ejecutor y el momento salen de la sesión y del reloj del
// servidor, no del cliente: aceptarlos permitiría atribuir una ejecución a
// otra persona.
// ---------------------------------------------------------------------
export const executeDecantInput = z
  .object({
    workOrderId: idSchema,
    wasteActual: z
      .number()
      .finite()
      .nonnegative()
      .refine(
        (value) => Math.abs(value * ML_SCALE - Math.round(value * ML_SCALE)) < ML_SCALE_EPSILON,
        "wasteActual admite hasta 3 decimales",
      ),
  })
  .strict();
export type ExecuteDecantInput = z.infer<typeof executeDecantInput>;

export const executeDecantOutput = z
  .object({
    order: adminDecantWorkOrderSchema,
    movements: z.array(adminMovementSchema),
    // RN-FRA-04: COGS = líquido + merma + insumos, en guaraníes enteros.
    cogs: pygAmountSchema,
    costBreakdown: z
      .object({
        liquid: pygAmountSchema,
        waste: pygAmountSchema,
        supplies: pygAmountSchema,
      })
      .strict(),
    // Insumos opcionales que faltaron y se ejecutó sin ellos (caso borde 4).
    skippedOptionalComponentIds: z.array(idSchema),
    // RN-LOT-04: la ejecución dejó el granel en el fondo no recuperable y el frasco se cerró
    // (`depleted`). `residueWriteOff` es la merma del fondo; es `null` si el frasco no se cerró o
    // quedó en cero. NO está en `movements` (son los de la orden: su COGS) ni suma al COGS.
    bulkLotDepleted: z.boolean(),
    residueWriteOff: adminMovementSchema.nullable(),
  })
  .strict();
export type ExecuteDecantOutput = z.infer<typeof executeDecantOutput>;

// ---------------------------------------------------------------------
// Cola de órdenes — RF-FRA-06: pendientes de ejecución (`pending` e
// `in_progress`), agrupadas por frasco de origen.
// ---------------------------------------------------------------------
export const listDecantOrdersInput = z
  .object({ status: z.enum(["pending", "in_progress"]).optional() })
  .strict();
export type ListDecantOrdersInput = z.infer<typeof listDecantOrdersInput>;

export const decantQueueGroupSchema = z
  .object({
    sourceLotId: idSchema,
    sourceLotCode: z.string().nullable(),
    // Apertura del frasco: el orden de las agrupaciones (la más antigua primero).
    openedAt: z.string().nullable(),
    // Saldo del granel y lo que sus órdenes abiertas comprometen (líquido más
    // merma esperada). Sin reservas todavía (WP-C18), dos órdenes pueden
    // comprometer el mismo granel: acá se ve si el frasco alcanza para su cola.
    onHandMl: z.number(),
    committedMl: z.number(),
    orders: z.array(adminDecantWorkOrderSchema),
  })
  .strict();
export type DecantQueueGroup = z.infer<typeof decantQueueGroupSchema>;

export const listDecantOrdersOutput = z
  .object({ groups: z.array(decantQueueGroupSchema) })
  .strict();
export type ListDecantOrdersOutput = z.infer<typeof listDecantOrdersOutput>;

// ---------------------------------------------------------------------
// Disponibilidad bajo pedido — RF-FRA-08, RN-FRA-06 (WP-C13d). Dos esquemas
// distintos, no uno con campos opcionales (.claude/rules/contracts.md):
// el del personal trae la cuenta y qué la limita; el público, solo el estado.
// ---------------------------------------------------------------------
export const decantAvailabilityStateSchema = z.enum(["available", "last_units", "out_of_stock"]);
export type DecantAvailabilityState = z.infer<typeof decantAvailabilityStateSchema>;

export const decantAvailabilityInput = z.object({ variantId: idSchema }).strict();
export type DecantAvailabilityQuery = z.infer<typeof decantAvailabilityInput>;

// Para quien vende y fracciona (`inventory.decant:plan`): cuántos decants se pueden
// prometer y por qué no más. Sin costos ni proveedores: lo lee el vendedor, que no
// tiene `inventory.stock:read`.
export const adminDecantAvailabilitySchema = z
  .object({
    variantId: idSchema,
    // `mín(byLiquid, bySupplies)` (RN-FRA-06): lo que una sola orden puede pedir hoy.
    availableUnits: z.number().int().nonnegative(),
    state: decantAvailabilityStateSchema,
    // Lo que da el líquido del frasco abierto con más libre, y lo que dan los insumos
    // del BOM (`null` si la variante no tiene BOM).
    byLiquid: z.number().int().nonnegative(),
    bySupplies: z.number().int().nonnegative().nullable(),
    limitedBy: z.enum(["liquid", "supplies"]),
    // Granel que se contó: el del frasco con más libre (no la suma de los abiertos).
    bulkAvailableMl: z.number().nonnegative(),
  })
  .strict();
export type AdminDecantAvailability = z.infer<typeof adminDecantAvailabilitySchema>;

// Lo que puede ver el público: el estado y nada más. Nunca la cantidad (AGENTS.md, «el
// stock se muestra como estado»), ni los ml de granel, ni qué insumo limita.
export const publicDecantAvailabilitySchema = z
  .object({ variantId: idSchema, state: decantAvailabilityStateSchema })
  .strict();
export type PublicDecantAvailability = z.infer<typeof publicDecantAvailabilitySchema>;

// ---------------------------------------------------------------------
// Ventas cobradas sin entrega — WP-C13i (RN-EST-03, RN-FRA-03). Las líneas de decant
// bajo pedido de una venta `paid` que quedaron sin orden activa (se canceló y no se
// replanificó): lo que el depósito o el dueño tiene que atender. Esquema solo del
// personal y SIN costos: lo lee quien tiene `inventory.decant:plan` (el vendedor, que no
// tiene `inventory.stock:read`), así que trae el precio de venta y nada del costo ni de
// la venta ni de la línea.
// ---------------------------------------------------------------------
export const listUndeliveredDecantSalesInput = z.object({}).strict();
export type ListUndeliveredDecantSalesInput = z.infer<typeof listUndeliveredDecantSalesInput>;

export const adminUndeliveredDecantSaleSchema = z
  .object({
    saleOrderId: idSchema,
    saleCode: z.string(),
    customerId: idSchema.nullable(),
    // Cuándo se cobró la venta (`confirmed_at`): el más antiguo primero.
    confirmedAt: z.string().nullable(),
    saleOrderLineId: idSchema,
    variantId: idSchema,
    sku: z.string(),
    productName: z.string().nullable(),
    qty: z.string(),
    uom: uomSchema,
    // Lo que el cliente pagó por la línea: precio de venta, no costo.
    lineTotalPyg: pygAmountSchema,
    // Cuántas órdenes de la línea se cancelaron (0 si nunca tuvo una) y cuál fue la última.
    cancelledOrders: z.number().int().nonnegative(),
    lastCancelledWorkOrderId: idSchema.nullable(),
  })
  .strict();
export type AdminUndeliveredDecantSale = z.infer<typeof adminUndeliveredDecantSaleSchema>;

export const listUndeliveredDecantSalesOutput = z
  .object({ lines: z.array(adminUndeliveredDecantSaleSchema) })
  .strict();
export type ListUndeliveredDecantSalesOutput = z.infer<typeof listUndeliveredDecantSalesOutput>;
