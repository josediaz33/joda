// Señas de clientes (WP-C20; RF-VTA-07, RF-VTA-08, docs/domain-rules.md RN-SEN).
//
// Un solo DTO, el administrativo: el storefront no lee señas (no hay vista
// pública de ellas, y una seña lleva el monto que pagó un cliente concreto).
// No tiene costos, proveedores ni márgenes que filtrar, pero el test de este
// archivo verifica que sigue sin tenerlos y que rechaza atributos ajenos.
//
// La seña es un PASIVO (RN-SEN-01): `availablePyg` es lo que queda como deuda
// con el cliente, no un ingreso. El dinero viaja como string de enteros en
// guaraníes (docs/api-conventions.md §3).
import { z } from "zod";
import { collectionPaymentInput } from "./collections.js";
import { paginatedOutputSchema, paginationInputSchema, pygAmountSchema } from "./shared/index.js";

const uuid = z.uuid();

/** Importe positivo en guaraníes que entra a la API: entero sin ceros a la izquierda, hasta 15 dígitos (bajo 2^53). */
const positivePygInput = z.string().regex(/^[1-9]\d{0,14}$/);

export const MAX_DEPOSIT_NOTES_LENGTH = 1000;
export const MAX_DEPOSIT_REASON_LENGTH = 500;

export const customerDepositApplicationSchema = z
  .object({
    id: uuid,
    saleOrderId: uuid,
    amountPyg: pygAmountSchema,
    appliedAt: z.iso.datetime(),
    appliedBy: uuid.nullable(),
  })
  .strict();

export const customerDepositSchema = z
  .object({
    id: uuid,
    customerId: uuid,
    /** El pedido al que la seña está enganchada (no aplicada); `null` si está libre. Un borrador enganchado no se borra. */
    saleOrderId: uuid.nullable(),
    amountPyg: pygAmountSchema,
    appliedPyg: pygAmountSchema,
    refundedPyg: pygAmountSchema,
    /** Lo que sigue siendo pasivo: `amountPyg − appliedPyg − refundedPyg` (RN-SEN-01). */
    availablePyg: pygAmountSchema,
    /** Fecha (sin hora) en que vence; una seña vencida con saldo no se cancela sola (RN-SEN-04). */
    expiresAt: z.iso.date().nullable(),
    notes: z.string().nullable(),
    createdAt: z.iso.datetime(),
    createdBy: uuid.nullable(),
    applications: z.array(customerDepositApplicationSchema),
  })
  .strict();
export type CustomerDepositDto = z.infer<typeof customerDepositSchema>;

export const customerDepositByIdInput = z.object({ id: uuid }).strict();

export const listCustomerDepositsInput = paginationInputSchema
  .extend({
    customerId: uuid.optional(),
    saleOrderId: uuid.optional(),
  })
  .strict();
export const listCustomerDepositsOutput = paginatedOutputSchema(customerDepositSchema);

/**
 * Registrar una seña recibida (RF-VTA-07). Hoy solo en guaraníes: una seña en moneda
 * extranjera necesita los cuatro campos del dinero (`amount_minor`, `currency`,
 * `fx_rate_to_pyg`, `amount_pyg`) y la tabla no los tiene todavía (WP-C20b). El cliente
 * es obligatorio: una seña sin cliente no se podría aplicar a nadie.
 */
export const createCustomerDepositInput = z
  .object({
    customerId: uuid,
    amountPyg: positivePygInput,
    /** Engancharla a un pedido que todavía no se cobró (del mismo cliente). */
    saleOrderId: uuid.nullable().optional(),
    expiresAt: z.iso.date().nullable().optional(),
    notes: z.string().trim().min(1).max(MAX_DEPOSIT_NOTES_LENGTH).nullable().optional(),
    /** A qué cuenta entra la seña (WP-T04). Sin él, la seña se registra sin mover dinero (compatibilidad). */
    payment: collectionPaymentInput.optional(),
  })
  .strict();
export type CreateCustomerDepositInput = z.infer<typeof createCustomerDepositInput>;

/** Aplicar (total o parcialmente) una seña a un pedido en `awaiting_payment` del mismo cliente (RN-SEN-03). */
export const applyCustomerDepositInput = z
  .object({
    depositId: uuid,
    saleOrderId: uuid,
    amountPyg: positivePygInput,
  })
  .strict();
export type ApplyCustomerDepositInput = z.infer<typeof applyCustomerDepositInput>;

/** Desvincular la seña del borrador al que estaba enganchada, para poder borrarlo (WP-C17). */
export const unlinkCustomerDepositInput = z.object({ id: uuid }).strict();

/**
 * Devolver al cliente parte o todo el pasivo de una seña (RF-VTA-08). El motivo es obligatorio:
 * una devolución de dinero sin motivo no se puede auditar.
 */
export const refundCustomerDepositInput = z
  .object({
    depositId: uuid,
    amountPyg: positivePygInput,
    reason: z.string().trim().min(1).max(MAX_DEPOSIT_REASON_LENGTH),
    /** Cuenta de donde sale el dinero devuelto; sin ella, la del cobro de la seña (WP-T04). */
    accountId: uuid.optional(),
  })
  .strict();
export type RefundCustomerDepositInput = z.infer<typeof refundCustomerDepositInput>;
