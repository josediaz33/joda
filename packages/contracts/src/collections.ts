// Cobros y señas a una cuenta (WP-T04; docs/domain-rules.md RN-COB-01…09).
//
// Cobrar es elegir en qué cuenta entra la plata. El importe NUNCA lo manda el cliente: sale del
// pedido (lo que falta tras las señas aplicadas) o de la seña. Lo que viaja es la cuenta, el medio y,
// si hace falta, el proveedor (QR) y una fecha anterior (nunca futura; no con efectivo). La comisión
// la fija la base según el medio (`collection_fee_rates`): quien cobra no la elige.
//
// Dos familias, distintas a propósito: la entrada del cobro (la ve y la manda quien vende) y la
// configuración de comisiones (`accounting.account:*`, dueño y encargado; la edita el dueño).
import { z } from "zod";

const uuid = z.uuid();

/** Espejo de `app.payment_method` sin `deposit_applied` (una seña aplicada no pasa por una cuenta). */
export const COLLECTION_METHODS = ["card", "transfer_sipap", "cash", "wallet", "other"] as const;
export const collectionMethodSchema = z.enum(COLLECTION_METHODS);
export type CollectionMethodDto = z.infer<typeof collectionMethodSchema>;

/** El QR es una tarjeta cobrada por QR: mismo medio y misma comisión. */
export const COLLECTION_PROVIDERS = ["qr"] as const;
export const collectionProviderSchema = z.enum(COLLECTION_PROVIDERS);

/** Tope de la comisión configurable: el 10 %, en puntos básicos. */
export const MAX_COLLECTION_FEE_BP = 1000;

/**
 * Dónde y cómo se cobra. Sin importe ni comisión: no los elige quien cobra. `capturedAt` es la fecha
 * del cobro cuando es anterior a ahora (como en el v2); con efectivo no se manda.
 */
export const collectionPaymentInput = z
  .object({
    accountId: uuid,
    method: collectionMethodSchema,
    provider: collectionProviderSchema.nullable().optional(),
    capturedAt: z.iso.datetime().optional(),
  })
  .strict();
export type CollectionPaymentInput = z.infer<typeof collectionPaymentInput>;

/** La comisión vigente de un medio y si es la del v2 (nadie la configuró). */
export const collectionFeeRateSchema = z
  .object({
    method: collectionMethodSchema,
    rateBp: z.number().int().min(0).max(MAX_COLLECTION_FEE_BP),
    isDefault: z.boolean(),
  })
  .strict();
export type CollectionFeeRateDto = z.infer<typeof collectionFeeRateSchema>;
export const listCollectionFeeRatesOutput = z
  .object({ items: z.array(collectionFeeRateSchema) })
  .strict();

/** Fijar la comisión de un medio (solo el dueño). 0 es válido: «sin comisión». */
export const setCollectionFeeRateInput = z
  .object({
    method: collectionMethodSchema,
    rateBp: z.number().int().min(0).max(MAX_COLLECTION_FEE_BP),
  })
  .strict();
export type SetCollectionFeeRateInput = z.infer<typeof setCollectionFeeRateInput>;
