// Egresos e ingresos manuales de las cuentas (WP-T05; docs/domain-rules.md RN-TES-10).
//
// Un gasto, un retiro personal, una devolución personal y «otro ingreso» son UN movimiento del ledger
// de dinero con categoría. El resultado es el renglón del extracto (`accountMovementSchema`): no hay un
// DTO aparte que repita el dinero. Es administrativo: es de `accounting.entry:write` y
// `accounting.account:read` (dueño y encargado); el vendedor no lo ve ni lo escribe. No hay vista
// pública.
//
// El dinero viaja como string de enteros en la unidad menor de su moneda (api-conventions §3).
import { z } from "zod";
import { cashDirectionSchema, fxRateInputSchema } from "./cashbox.js";

const uuid = z.uuid();
/** Hasta 14 dígitos, como en la caja: el snapshot en guaraníes no desborda un bigint. */
const positiveMinorInput = z.string().regex(/^[1-9]\d{0,13}$/);

export const MAX_ENTRY_CONCEPT_LENGTH = 200;
export const MAX_ENTRY_REFERENCE_LENGTH = 200;

/**
 * El comprobante: el número de la factura o ticket, o un enlace. Texto libre y opcional (decisión
 * provisional de WP-T05: subir el archivo es otro WP).
 */
export const entryReferenceSchema = z.string().trim().min(1).max(MAX_ENTRY_REFERENCE_LENGTH);

/**
 * Registrar un gasto, un retiro o un ingreso manual (RN-TES-10). `direction` es el sentido respecto
 * de la cuenta: `out` un gasto o retiro, `in` un ingreso manual. La categoría es obligatoria y de ese
 * sentido. El importe es en la moneda de la cuenta; el cambio es obligatorio si es en dólares y no se
 * manda si es en guaraníes. La fecha es opcional (puede ser anterior, nunca futura) y no se manda si
 * la cuenta es la caja.
 */
export const createEntryInput = z
  .object({
    accountId: uuid,
    direction: cashDirectionSchema,
    categoryId: uuid,
    amountMinor: positiveMinorInput,
    fxRateToPyg: fxRateInputSchema.nullable().optional(),
    concept: z.string().trim().min(1).max(MAX_ENTRY_CONCEPT_LENGTH),
    reference: entryReferenceSchema.optional(),
    occurredAt: z.iso.datetime().optional(),
  })
  .strict();
export type CreateEntryInput = z.infer<typeof createEntryInput>;
