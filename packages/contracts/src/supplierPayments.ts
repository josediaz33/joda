// Pagos a proveedor ligados a la orden de compra (WP-T05; docs/domain-rules.md RN-TES-11).
//
// Un pago es de UNA orden de compra, en la moneda de la ORDEN, y se descuenta de una cuenta. La orden
// muestra cuánto se debe, cuánto se pagó y cuánto falta. Es administrativo: es de
// `accounting.entry:write` (pagar) y `accounting.account:write` (anular), y todo exige leer cuentas;
// el vendedor no lo ve. No hay vista pública: el proveedor y lo que se le pagó jamás salen del lado
// público.
//
// El dinero viaja como string de enteros en la unidad menor de su moneda (api-conventions §3).
import { z } from "zod";
import { cashCurrencySchema, fxRateInputSchema } from "./cashbox.js";
import { entryReferenceSchema, MAX_ENTRY_CONCEPT_LENGTH } from "./entries.js";

const uuid = z.uuid();
const minorAmountSchema = z.string().regex(/^-?\d+$/, "el importe debe ser un entero en string");
/** Hasta 14 dígitos, como en la caja: el snapshot en guaraníes no desborda un bigint. */
const positiveMinorInput = z.string().regex(/^[1-9]\d{0,13}$/);

export const SUPPLIER_PAYMENT_KINDS = ["payment", "reversal"] as const;
export const supplierPaymentKindSchema = z.enum(SUPPLIER_PAYMENT_KINDS);

export const SUPPLIER_PAYMENT_STATUSES = ["unpaid", "partial", "paid"] as const;
export const supplierPaymentStatusSchema = z.enum(SUPPLIER_PAYMENT_STATUSES);
export type SupplierPaymentStatusDto = z.infer<typeof supplierPaymentStatusSchema>;

/** Un pago (o la anulación de uno), en la moneda de la orden, con los cuatro campos del dinero. */
export const supplierPaymentSchema = z
  .object({
    id: uuid,
    purchaseOrderId: uuid,
    kind: supplierPaymentKindSchema,
    /** El pago que esta fila anula; `null` en un pago. */
    reversesPaymentId: uuid.nullable(),
    /** El pago que la anuló; `null` si sigue vigente o si esta fila es una anulación. */
    reversedByPaymentId: uuid.nullable(),
    /** La cuenta de la que salió (o a la que volvió) la plata. */
    accountId: uuid,
    currency: cashCurrencySchema,
    amountMinor: minorAmountSchema,
    fxRateToPyg: z.string(),
    amountPyg: minorAmountSchema,
    /** El comprobante del pago (número o enlace), si se anotó. */
    reference: z.string().nullable(),
    /** El motivo, solo en la anulación. */
    reason: z.string().nullable(),
    occurredAt: z.iso.datetime(),
    createdAt: z.iso.datetime(),
    createdBy: uuid,
    /** La sesión de caja si la cuenta es la caja. */
    cashSessionId: uuid.nullable(),
  })
  .strict();
export type SupplierPaymentDto = z.infer<typeof supplierPaymentSchema>;

/** Cuánto se debe de una orden, cuánto se pagó (neto de anulados) y cuánto falta, con sus pagos. */
export const orderPaymentsSchema = z
  .object({
    purchaseOrderId: uuid,
    /** La moneda de la orden: todos los importes de abajo son en ella. */
    currency: cashCurrencySchema,
    /** El estado de la orden de compra. */
    orderStatus: z.string(),
    dueMinor: minorAmountSchema,
    paidMinor: minorAmountSchema,
    remainingMinor: minorAmountSchema,
    status: supplierPaymentStatusSchema,
    /** Si la orden admite pagos hoy (aprobada o más, no cancelada). */
    payable: z.boolean(),
    /** Del más reciente al más antiguo. */
    payments: z.array(supplierPaymentSchema),
  })
  .strict();
export type OrderPaymentsDto = z.infer<typeof orderPaymentsSchema>;

export const orderPaymentsInput = z.object({ purchaseOrderId: uuid }).strict();

/**
 * Pagar una orden (RN-TES-11). `amountMinor` es el importe en la moneda de la ORDEN y no supera lo que
 * falta. El cambio es obligatorio si la orden es en dólares (también si se paga desde una cuenta en
 * guaraníes: fija lo que sale de ella) y no se manda si es en guaraníes. La fecha es opcional (puede
 * ser anterior, nunca futura) y no se manda si la cuenta es la caja.
 */
export const createSupplierPaymentInput = z
  .object({
    purchaseOrderId: uuid,
    accountId: uuid,
    amountMinor: positiveMinorInput,
    fxRateToPyg: fxRateInputSchema.nullable().optional(),
    reference: entryReferenceSchema.optional(),
    occurredAt: z.iso.datetime().optional(),
  })
  .strict();
export type CreateSupplierPaymentInput = z.infer<typeof createSupplierPaymentInput>;

/** Anular un pago con el inverso, una sola vez (del dueño). */
export const reverseSupplierPaymentInput = z
  .object({
    paymentId: uuid,
    reason: z.string().trim().min(1).max(MAX_ENTRY_CONCEPT_LENGTH),
  })
  .strict();
export type ReverseSupplierPaymentInput = z.infer<typeof reverseSupplierPaymentInput>;
