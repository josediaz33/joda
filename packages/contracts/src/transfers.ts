// Transferencias entre cuentas propias (WP-T03; docs/domain-rules.md RN-TES-09).
//
// Una transferencia son dos movimientos del ledger de dinero ligados por `transferId`. El DTO las
// presenta como una sola operación: de qué cuenta salió, a cuál entró, cuánto en cada moneda y a qué
// cambio. Es administrativo: lleva el valor de las cuentas, así que es de `accounting.transfer:write`
// y `accounting.account:read` (dueño y encargado); el vendedor no lo ve. No hay vista pública.
//
// El dinero viaja como string de enteros en la unidad menor de su moneda (api-conventions §3).
import { z } from "zod";
import { cashCurrencySchema, fxRateInputSchema } from "./cashbox.js";

const uuid = z.uuid();
const minorAmountSchema = z.string().regex(/^-?\d+$/, "el importe debe ser un entero en string");
/** Hasta 14 dígitos, como en la caja: el snapshot en guaraníes no desborda un bigint. */
const positiveMinorInput = z.string().regex(/^[1-9]\d{0,13}$/);

export const MAX_TRANSFER_CONCEPT_LENGTH = 200;
const concept = z.string().trim().min(1).max(MAX_TRANSFER_CONCEPT_LENGTH);

/** Una transferencia: la salida del origen y la entrada al destino, vistas como una sola operación. */
export const transferSchema = z
  .object({
    /** Liga las dos patas del ledger. */
    id: uuid,
    fromAccountId: uuid,
    toAccountId: uuid,
    /** Lo que sale del origen, en la moneda del origen. */
    fromAmountMinor: minorAmountSchema,
    fromCurrency: cashCurrencySchema,
    /** Lo que entra al destino, en la moneda del destino. Si las monedas difieren, otro importe. */
    toAmountMinor: minorAmountSchema,
    toCurrency: cashCurrencySchema,
    /** El cambio de la pata en dólares; «1» si las dos cuentas son en guaraníes. */
    fxRateToPyg: z.string(),
    /** El valor en guaraníes de la operación (el mismo en las dos patas). */
    amountPyg: minorAmountSchema,
    concept: z.string(),
    /** Cuándo ocurrió (puede ser anterior a cuando se registró). */
    occurredAt: z.iso.datetime(),
    createdAt: z.iso.datetime(),
    createdBy: uuid,
    /** La sesión de caja si una de las cuentas es la caja. */
    cashSessionId: uuid.nullable(),
    /** Si esta transferencia anula a otra. */
    reversesTransferId: uuid.nullable(),
    /** Si otra la anuló. */
    reversedByTransferId: uuid.nullable(),
  })
  .strict();
export type TransferDto = z.infer<typeof transferSchema>;

export const transferByIdInput = z.object({ id: uuid }).strict();

/**
 * Transferir (RN-TES-09). `amountMinor` es el importe en la moneda de las dos cuentas; si difieren,
 * el de la cuenta en dólares, y el cambio fija el valor en guaraníes de las dos patas. El cambio es
 * obligatorio si alguna cuenta es en dólares y no se manda si las dos son en guaraníes. La fecha es
 * opcional (puede ser anterior, nunca futura) y no se manda si una cuenta es la caja.
 */
export const createTransferInput = z
  .object({
    fromAccountId: uuid,
    toAccountId: uuid,
    amountMinor: positiveMinorInput,
    fxRateToPyg: fxRateInputSchema.nullable().optional(),
    concept: concept.optional(),
    occurredAt: z.iso.datetime().optional(),
  })
  .strict();
export type CreateTransferInput = z.infer<typeof createTransferInput>;

/** Anular una transferencia con la inversa, las dos patas juntas y una sola vez. */
export const reverseTransferInput = z.object({ transferId: uuid, reason: concept }).strict();
export type ReverseTransferInput = z.infer<typeof reverseTransferInput>;
