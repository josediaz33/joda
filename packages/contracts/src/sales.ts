// Ventas de mostrador (WP-C17; RF-VTA-01…03, docs/api-conventions.md §3 y §7).
//
// Un solo DTO, el administrativo: el storefront no lee pedidos desde acá (su
// checkout es del bloque G). Y ese DTO no lleva el costo de lo vendido
// (`cogs_pyg`, del pedido y de cada línea): el vendedor tiene
// `sales.order:read` y no tiene permiso para ver costos (WP-B11f/B11g,
// migración 0037). El costo se agrega a una proyección propia, con su permiso,
// cuando se decida qué ve cada rol de una venta.
import { z } from "zod";
import { collectionPaymentInput } from "./collections.js";
import {
  MAX_PAGE_SIZE,
  paginatedOutputSchema,
  paginationInputSchema,
  pygAmountSchema,
} from "./shared/index.js";

const uuid = z.uuid();

/** Importe en guaraníes que entra a la API: entero no negativo, hasta 15 dígitos (bajo 2^53, así el dominio no pierde precisión). */
const pygInput = z.string().regex(/^(0|[1-9]\d{0,14})$/);

/** Unidades vendidas: un entero positivo. Para un decant, cantidad de decants, no de ml. */
const wholeQuantity = z.string().regex(/^[1-9]\d{0,5}$/);

export const MAX_SALE_ORDER_LINES = 100;
export const MAX_SALE_ORDER_NOTES_LENGTH = 1000;
export const MAX_TRANSITION_REASON_LENGTH = 500;

const saleOrderStatus = z.enum([
  "draft",
  "awaiting_payment",
  "paid",
  "preparing",
  "ready",
  "shipped",
  "delivered",
  "cancelled",
  "refunded",
]);

export const saleOrderLineSchema = z
  .object({
    id: uuid,
    variantId: uuid,
    serialUnitId: uuid.nullable(),
    qty: z.string(),
    uom: z.enum(["unit", "ml"]),
    unitPricePyg: pygAmountSchema,
    /** La parte del descuento del pedido que le toca a la línea; la suma de todas es el descuento del pedido. */
    discountPyg: pygAmountSchema,
    /** Lo que el cliente paga por la línea: `qty × unitPricePyg − discountPyg`. Es la base del IVA y del margen. */
    lineTotalPyg: pygAmountSchema,
    vatRate: z.enum(["iva_10", "iva_5", "exenta"]),
    vatPyg: pygAmountSchema,
    position: z.number().int(),
  })
  .strict();

export const saleOrderTransitionSchema = z
  .object({
    id: z.string(),
    fromStatus: saleOrderStatus.nullable(),
    toStatus: saleOrderStatus,
    actorId: uuid.nullable(),
    audience: z.enum(["staff", "customer", "system"]),
    reason: z.string().nullable(),
    occurredAt: z.iso.datetime(),
  })
  .strict();

/**
 * Una reserva de stock de la venta (RN-RES-06): lo que se prometió al pasar el
 * pedido a `awaiting_payment`, hasta cuándo, y si ya se liberó. Sin costos: es
 * cantidad y vencimiento, nada del costo de lo reservado. La cantidad exacta de
 * stock que queda NO sale: `qty` es lo que ESTE pedido reservó, no el saldo.
 */
export const saleOrderReservationSchema = z
  .object({
    id: uuid,
    variantId: uuid,
    /** El reloj reservado, si la línea es de una variante serializada; `null` si la reserva es por variante. */
    serialUnitId: uuid.nullable(),
    qty: z.string(),
    reason: z.enum([
      "checkout",
      "order_pending_payment",
      "deposit_hold",
      "decant_hold",
      "manual_hold",
    ]),
    expiresAt: z.iso.datetime(),
    /** Cuándo se liberó (cancelación, vencimiento o consumo); `null` mientras sigue prometida. */
    releasedAt: z.iso.datetime().nullable(),
  })
  .strict();
export type SaleOrderReservationDto = z.infer<typeof saleOrderReservationSchema>;

export const saleOrderSchema = z
  .object({
    id: uuid,
    channelId: uuid,
    customerId: uuid.nullable(),
    /** El nombre del cliente (WP-E08c): la lista y el detalle lo muestran sin otra consulta. `null` si es de mostrador. */
    customerName: z.string().nullable(),
    code: z.string(),
    status: saleOrderStatus,
    subtotalPyg: pygAmountSchema,
    discountPyg: pygAmountSchema,
    shippingPyg: pygAmountSchema,
    totalPyg: pygAmountSchema,
    vat10Pyg: pygAmountSchema,
    vat5Pyg: pygAmountSchema,
    exemptPyg: pygAmountSchema,
    notes: z.string().nullable(),
    placedAt: z.iso.datetime().nullable(),
    confirmedAt: z.iso.datetime().nullable(),
    cancelledAt: z.iso.datetime().nullable(),
    createdBy: uuid.nullable(),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
    lines: z.array(saleOrderLineSchema),
    transitions: z.array(saleOrderTransitionSchema),
    /** Las reservas del pedido, vivas y liberadas (WP-C18b). Un borrador no tiene ninguna. */
    reservations: z.array(saleOrderReservationSchema),
  })
  .strict();
export type SaleOrderDto = z.infer<typeof saleOrderSchema>;

/**
 * El precio de cada línea NO viaja: sale de la variante, en el servidor. Lo que
 * el cliente aporta es qué se vende, cuántas unidades y, para un reloj, cuál
 * unidad. `totalPyg` es el total que el cliente mostró en pantalla: si no
 * coincide con el que calcula el servidor (RN-VTA-01), se rechaza.
 */
export const createSaleOrderInput = z
  .object({
    channelId: uuid,
    customerId: uuid.nullable().optional(),
    discountPyg: pygInput.optional(),
    totalPyg: pygInput.optional(),
    notes: z.string().trim().min(1).max(MAX_SALE_ORDER_NOTES_LENGTH).nullable().optional(),
    lines: z
      .array(
        z
          .object({
            variantId: uuid,
            qty: wholeQuantity,
            serialUnitId: uuid.nullable().optional(),
          })
          .strict(),
      )
      .min(1)
      .max(MAX_SALE_ORDER_LINES),
  })
  .strict();
export type CreateSaleOrderInput = z.infer<typeof createSaleOrderInput>;

export const saleOrderByIdInput = z.object({ id: uuid }).strict();
export const removeSaleOrderOutput = z.object({ ok: z.literal(true) }).strict();

export const listSaleOrdersInput = paginationInputSchema
  .extend({
    status: saleOrderStatus.optional(),
    customerId: uuid.optional(),
    /**
     * Solo estos pedidos (WP-E08c): quien tiene una lista de ventas (las cobradas sin entrega) trae
     * sus pedidos en UNA consulta y no uno por fila. Como mucho una página.
     */
    ids: z.array(uuid).min(1).max(MAX_PAGE_SIZE).optional(),
  })
  .strict();
export type ListSaleOrdersInput = z.infer<typeof listSaleOrdersInput>;
export const listSaleOrdersOutput = paginatedOutputSchema(saleOrderSchema);

/**
 * Solo las transiciones que no tocan inventario ni cobro (RN-VTA-02): pasar a
 * `awaiting_payment` y cancelar (un pedido con órdenes de fraccionamiento sin
 * cancelar no se cancela). Confirmar el pago es `confirmSaleOrderInput` (WP-C19); anular una venta cobrada es `refundSaleOrderInput` (WP-C21).
 */
export const transitionSaleOrderInput = z
  .object({
    id: uuid,
    toStatus: z.enum(["awaiting_payment", "cancelled"]),
    reason: z.string().trim().min(1).max(MAX_TRANSITION_REASON_LENGTH).nullable().optional(),
  })
  .strict();
export type TransitionSaleOrderInput = z.infer<typeof transitionSaleOrderInput>;

/**
 * Confirmar el pago (WP-C19, RF-VTA-05, RN-VTA-02): `awaiting_payment → paid`.
 * Es lo que consume el inventario, así que no es una transición más de
 * `transitionSaleOrderInput`: tiene su procedimiento, su `Idempotency-Key` y
 * su respuesta es el pedido administrativo de siempre, sin costos (el COGS que
 * esta operación calcula y persiste NO viaja: lo lee quien tenga permiso de
 * costos, WP-B11g). El monto no viaja: es lo que falta del pedido tras las señas aplicadas. Con
 * `payment` (WP-T04) el cobro entra a una cuenta y su comisión sale de ella; sin él el personal
 * confirma que el pago ocurrió y no se mueve dinero (compatibilidad, `docs/decisiones/WP-T04.md`).
 */
export const confirmSaleOrderInput = z
  .object({
    id: uuid,
    reason: z.string().trim().min(1).max(MAX_TRANSITION_REASON_LENGTH).nullable().optional(),
    /** A qué cuenta entra el cobro (WP-T04). Sin él, el pedido se confirma sin registrar el dinero (compatibilidad; ver docs/decisiones/WP-T04.md). */
    payment: collectionPaymentInput.optional(),
  })
  .strict();
export type ConfirmSaleOrderInput = z.infer<typeof confirmSaleOrderInput>;

/**
 * Anular una venta cobrada (WP-C21, RF-VTA-09, RN-VTA-03): `paid` (y los estados
 * siguientes) `→ refunded`, devolviendo el inventario por reversión. Tiene su
 * procedimiento, su permiso (`sales.order:refund`) y su `Idempotency-Key`, y no
 * es una transición más de `transitionSaleOrderInput`. El motivo es OBLIGATORIO:
 * una anulación sin motivo no se puede auditar. Sin monto: se devuelve lo cobrado (WP-T04), desde
 * la cuenta del cobro o la que se elija con `accountId`. La respuesta es el pedido
 * administrativo de siempre, sin costos.
 */
export const refundSaleOrderInput = z
  .object({
    id: uuid,
    reason: z.string().trim().min(1).max(MAX_TRANSITION_REASON_LENGTH),
    /** Cuenta de donde sale el dinero devuelto; sin ella, la del cobro (WP-T04). */
    accountId: uuid.optional(),
  })
  .strict();
export type RefundSaleOrderInput = z.infer<typeof refundSaleOrderInput>;

/**
 * Un canal de venta del tenant (WP-C17b): de dónde sale el `channelId` de
 * `sales.order.create`. Un solo DTO, el administrativo. No lleva `price_policy`
 * (la política de precios por canal es RF-MKT-08, P2): hoy ningún cálculo la lee.
 */
export const salesChannelSchema = z
  .object({
    id: uuid,
    /** `presencial`, `web`…: el identificador estable del canal dentro del tenant. */
    code: z.string(),
    name: z.string(),
    stockPolicy: z.enum(["shared", "allocated"]),
    /** Un canal inactivo existe pero no admite pedidos nuevos (`sales.order.create` lo rechaza). */
    isActive: z.boolean(),
  })
  .strict();
export type SalesChannelDto = z.infer<typeof salesChannelSchema>;

/** Sin paginar: un tenant tiene un puñado de canales (presencial, web, redes). Sin entrada: lista los del tenant de la sesión. */
export const listSalesChannelsOutput = z.object({ items: z.array(salesChannelSchema) }).strict();

// ---------------------------------------------------------------------
// Lecturas de quien arma el pedido (WP-E08c). Las pide `sales.order:write`: el
// vendedor elige el cliente y el reloj sin `inventory.stock:read`. Por eso son
// esquemas PROPIOS, no el administrativo de inventario con campos opcionales:
// ni costo ni lote ni nada que deje reconstruir un costo (el lote lleva el
// costo puesto, y quien tiene su id lo cruza con el ledger).
// ---------------------------------------------------------------------

export const MIN_CUSTOMER_SEARCH_LENGTH = 2;
export const MAX_CUSTOMER_SEARCH_LENGTH = 100;
export const MAX_CUSTOMER_SEARCH_RESULTS = 20;

/** Busca por nombre o por número de documento, sin distinguir mayúsculas. Solo clientes activos. */
export const searchSaleCustomersInput = z
  .object({
    query: z.string().trim().min(MIN_CUSTOMER_SEARCH_LENGTH).max(MAX_CUSTOMER_SEARCH_LENGTH),
    limit: z.number().int().min(1).max(MAX_CUSTOMER_SEARCH_RESULTS).optional(),
  })
  .strict();
export type SearchSaleCustomersInput = z.infer<typeof searchSaleCustomersInput>;

/**
 * Un cliente tal como lo ve quien arma el pedido: lo justo para reconocerlo. Sin correo ni
 * teléfono (decisión provisional de WP-E08c, docs/decisiones/WP-E08c.md): el documento ya
 * distingue a dos clientes con el mismo nombre.
 */
export const saleCustomerOptionSchema = z
  .object({
    id: uuid,
    fullName: z.string(),
    /** CI, RUC o pasaporte, como se cargó; `null` si no tiene. */
    docType: z.string().nullable(),
    docNumber: z.string().nullable(),
  })
  .strict();
export type SaleCustomerOptionDto = z.infer<typeof saleCustomerOptionSchema>;

export const searchSaleCustomersOutput = z
  .object({ items: z.array(saleCustomerOptionSchema) })
  .strict();
export type SearchSaleCustomersOutput = z.infer<typeof searchSaleCustomersOutput>;

/** Las unidades vendibles de UNA variante serializada. */
export const listAvailableSerialUnitsInput = z
  .object({
    variantId: uuid,
    cursor: z.string().optional(),
    limit: z.number().int().min(1).max(MAX_PAGE_SIZE).optional(),
  })
  .strict();
export type ListAvailableSerialUnitsInput = z.infer<typeof listAvailableSerialUnitsInput>;

/**
 * Una unidad serializada que se puede vender: `available` y sin una reserva viva de nadie. Sin
 * lote, sin costo, sin estado (siempre es `available`) y sin la línea de venta.
 */
export const saleSerialUnitOptionSchema = z
  .object({
    id: uuid,
    serialNumber: z.string(),
    /** `date` de Postgres: AAAA-MM-DD; `null` si no tiene garantía cargada. */
    warrantyUntil: z.string().nullable(),
  })
  .strict();
export type SaleSerialUnitOptionDto = z.infer<typeof saleSerialUnitOptionSchema>;

export const listAvailableSerialUnitsOutput = paginatedOutputSchema(saleSerialUnitOptionSchema);
export type ListAvailableSerialUnitsOutput = z.infer<typeof listAvailableSerialUnitsOutput>;
