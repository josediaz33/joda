// Recepciones de compra (WP-C15; RF-MKT-04…07, docs/domain-rules.md RN-REC-01…04).
//
// DOS DTO DISTINTOS, no uno con campos opcionales (docs/api-conventions.md §3,
// .claude/rules/contracts.md): el del DEPÓSITO (`receiptDraft*`: cantidades, lote del fabricante,
// vencimiento y seriales, sin ningún precio, gasto ni tipo de cambio) y el ADMINISTRATIVO
// (`goodsReceipt*`: con los costos, para quien tiene `market.purchase_order:read`). El depósito
// recibe una orden que no puede leer, así que la ve por `receivableOrderSchema`, también sin precios.
import { z } from "zod";
import { currencySchema, paginatedOutputSchema, paginationInputSchema } from "./shared/index.js";

const uuid = z.uuid();
const MAX_MINOR = "9223372036854775807";
function fitsUnsignedInteger(value: string, maximum: string): boolean {
  const digits = value.replace(/^0+/, "") || "0";
  return digits.length < maximum.length || (digits.length === maximum.length && digits <= maximum);
}
const nonnegativeMinor = z
  .string()
  .regex(/^\d+$/)
  .refine((value) => fitsUnsignedInteger(value, MAX_MINOR));
const positiveQuantity = z
  .string()
  .regex(/^(?:[1-9]\d*(?:\.\d{1,3})?|0\.(?!0{1,3}$)\d{1,3})$/)
  .refine((value) => value.split(".")[0]!.length <= 11);
/** Tipo de cambio REAL de la recepción: positivo, hasta 8 decimales (`fx_rate`, numeric(18,8)). */
const realFxRate = z
  .string()
  .regex(/^(?!0+(?:\.0+)?$)\d+(?:\.\d{1,8})?$/)
  .refine((value) => value.split(".")[0]!.replace(/^0+/, "").length <= 10);
const uom = z.enum(["unit", "ml"]);
const receiptStatus = z.enum(["draft", "posted", "cancelled"]);
const serialNumber = z.string().trim().min(1).max(120);
// `by_volume` queda fuera a propósito: no hay un volumen por línea de donde sacarlo (WP-C15b).
const receiptFreightMethod = z.enum(["by_value", "by_unit", "manual"]);

// ---------------------------------------------------------------------
// Depósito: la orden que recibe, sin precios.
// ---------------------------------------------------------------------
export const receivableOrderInput = z.object({ code: z.string().trim().min(1) }).strict();
export const receivableOrderLineSchema = z
  .object({
    id: uuid,
    variantId: uuid,
    uom,
    qtyOrdered: z.string(),
    qtyReceived: z.string(),
    qtyPending: z.string(),
    position: z.number().int(),
  })
  .strict();
export const receivableOrderSchema = z
  .object({
    orderId: uuid,
    code: z.string(),
    status: z.enum([
      "draft",
      "pending_approval",
      "approved",
      "sent",
      "partially_received",
      "received",
      "cancelled",
    ]),
    lines: z.array(receivableOrderLineSchema),
  })
  .strict();
export type ReceivableOrderDto = z.infer<typeof receivableOrderSchema>;

const receiptLineInput = z
  .object({
    purchaseOrderLineId: uuid,
    qtyReceived: positiveQuantity,
    batchCode: z.string().trim().min(1).max(120).nullable().optional(),
    expiryAt: z.iso.date().nullable().optional(),
    /** Uno por unidad recibida de una variante serializada; en el borrador pueden faltar. */
    serialNumbers: z.array(serialNumber).max(1000).optional(),
  })
  .strict();
export const createReceiptDraftInput = z
  .object({
    /** El depósito identifica la orden por su código: no puede leerla por id. */
    orderCode: z.string().trim().min(1),
    code: z.string().trim().min(1).max(60),
    notes: z.string().nullable().optional(),
    lines: z.array(receiptLineInput).min(1).max(200),
  })
  .strict();
export type CreateReceiptDraftInput = z.infer<typeof createReceiptDraftInput>;

export const receiptDraftLineSchema = z
  .object({
    id: uuid,
    purchaseOrderLineId: uuid,
    variantId: uuid,
    qtyReceived: z.string(),
    uom,
    batchCode: z.string().nullable(),
    expiryAt: z.string().nullable(),
    serialNumbers: z.array(z.string()),
  })
  .strict();
export const receiptDraftSchema = z
  .object({
    id: uuid,
    purchaseOrderId: uuid,
    code: z.string(),
    status: receiptStatus,
    receivedAt: z.iso.datetime(),
    receivedBy: uuid,
    notes: z.string().nullable(),
    lines: z.array(receiptDraftLineSchema),
  })
  .strict();
export type ReceiptDraftDto = z.infer<typeof receiptDraftSchema>;
export const listReceiptDraftsInput = paginationInputSchema.strict();
export const listReceiptDraftsOutput = paginatedOutputSchema(receiptDraftSchema);
export const receiptByIdInput = z.object({ id: uuid }).strict();
export const cancelReceiptInput = z
  .object({ id: uuid, reason: z.string().trim().min(1).nullable().optional() })
  .strict();

// ---------------------------------------------------------------------
// Administrativo: la recepción con sus costos.
// ---------------------------------------------------------------------
export const goodsReceiptLineSchema = receiptDraftLineSchema
  .extend({
    /** Precio unitario de la orden, en unidades menores de la moneda de la orden. */
    unitPriceMinor: nonnegativeMinor,
    /** Flete, despacho y otros prorrateados a la línea, en guaraníes (RN-REC-02). */
    allocatedFreightPyg: nonnegativeMinor,
    lotId: uuid.nullable(),
  })
  .strict();
export const goodsReceiptSchema = z
  .object({
    id: uuid,
    purchaseOrderId: uuid,
    code: z.string(),
    status: receiptStatus,
    currency: currencySchema,
    /** El tipo de cambio REAL de la recepción; nulo mientras es borrador (RN-COS-01). */
    fxRateToPyg: z.string().nullable(),
    freightMinor: nonnegativeMinor,
    customsMinor: nonnegativeMinor,
    otherCostsMinor: nonnegativeMinor,
    freightMethod: z.enum(["by_value", "by_unit", "by_volume", "manual"]),
    receivedAt: z.iso.datetime(),
    receivedBy: uuid,
    postedAt: z.iso.datetime().nullable(),
    notes: z.string().nullable(),
    lines: z.array(goodsReceiptLineSchema),
  })
  .strict();
export type GoodsReceiptDto = z.infer<typeof goodsReceiptSchema>;
export const listGoodsReceiptsInput = paginationInputSchema
  .extend({ purchaseOrderId: uuid.optional(), status: receiptStatus.optional() })
  .strict();
export const listGoodsReceiptsOutput = paginatedOutputSchema(goodsReceiptSchema);

/**
 * Contabilizar: quien tiene `market.purchase_order:read` y `:receive` fija el tipo de cambio real
 * y los gastos de ESTA recepción (RN-COS-01: no los de la orden) y el método de prorrateo.
 * Con `manual`, el monto de cada línea suma exactamente los gastos (RN-COS-02).
 */
export const postReceiptInput = z
  .object({
    id: uuid,
    fxRateToPyg: realFxRate,
    freightMinor: nonnegativeMinor.optional(),
    customsMinor: nonnegativeMinor.optional(),
    otherCostsMinor: nonnegativeMinor.optional(),
    freightMethod: receiptFreightMethod.optional(),
    manualExpenses: z
      .array(z.object({ lineId: uuid, amountMinor: nonnegativeMinor }).strict())
      .max(200)
      .optional(),
  })
  .strict();
export type PostReceiptInput = z.infer<typeof postReceiptInput>;
