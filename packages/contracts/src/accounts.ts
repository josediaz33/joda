// Cuentas de dinero (WP-T01; docs/domain-rules.md RN-TES-01…07).
//
// Dos familias de DTO, distintas a propósito (no el mismo con campos opcionales):
//   · `accountSchema` y `accountMovementSchema`: llevan SALDOS y extracto. Son de
//     `accounting.account:*` (dueño y encargado).
//   · `accountOptionSchema`: la lista para elegir cuenta al cobrar, que ve el vendedor. Sin saldo,
//     sin cuenta contable y sin movimientos.
// Ninguno tiene vista pública.
//
// El dinero viaja como string de enteros en la unidad menor de su moneda (api-conventions §3).
import { z } from "zod";
import { cashCurrencySchema, cashDirectionSchema, fxRateInputSchema } from "./cashbox.js";
import { movementCategoryRefSchema } from "./movementCategoryRef.js";
import { paginatedOutputSchema, paginationInputSchema } from "./shared/index.js";

const uuid = z.uuid();

export const ACCOUNT_TYPES = ["cash", "bank", "wallet", "credit_card", "debt", "other"] as const;
export const accountTypeSchema = z.enum(ACCOUNT_TYPES);
export type AccountTypeDto = z.infer<typeof accountTypeSchema>;

export const ACCOUNT_MOVEMENT_KINDS = [
  "regular",
  "opening_balance",
  "adjustment",
  "reversal",
  "cash_opening",
  "cash_count",
  "transfer",
] as const;
export const accountMovementKindSchema = z.enum(ACCOUNT_MOVEMENT_KINDS);

export const MAX_ACCOUNT_NAME_LENGTH = 80;
export const MAX_ACCOUNT_CONCEPT_LENGTH = 200;

const minorAmountSchema = z.string().regex(/^-?\d+$/, "el importe debe ser un entero en string");
/** Hasta 14 dígitos, como en la caja: el snapshot en guaraníes no desborda un bigint. */
const positiveMinorInput = z.string().regex(/^[1-9]\d{0,13}$/);
const accountName = z.string().trim().min(1).max(MAX_ACCOUNT_NAME_LENGTH);
const reason = z.string().trim().min(1).max(MAX_ACCOUNT_CONCEPT_LENGTH);

/** Una cuenta con su saldo. En tarjeta y deuda, el saldo es lo que se debe. */
export const accountSchema = z
  .object({
    id: uuid,
    name: z.string(),
    type: accountTypeSchema,
    currency: cashCurrencySchema,
    /** Una de las dos cuentas de la caja: se mueve desde la caja. */
    isCashbox: z.boolean(),
    chartAccountId: uuid,
    /** `null` si el rol no lee el plan de cuentas. */
    chartAccountCode: z.string().nullable(),
    chartAccountName: z.string().nullable(),
    balanceMinor: minorAmountSchema,
    archivedAt: z.iso.datetime().nullable(),
    createdAt: z.iso.datetime(),
  })
  .strict();
export type AccountDto = z.infer<typeof accountSchema>;

/** Lo que ve quien cobra: a qué cuenta va la plata, nada de cuánta hay. */
export const accountOptionSchema = z
  .object({
    id: uuid,
    name: z.string(),
    type: accountTypeSchema,
    currency: cashCurrencySchema,
    isCashbox: z.boolean(),
  })
  .strict();
export type AccountOptionDto = z.infer<typeof accountOptionSchema>;
export const accountOptionsOutput = z.object({ items: z.array(accountOptionSchema) }).strict();

/** Un renglón del extracto. */
export const accountMovementSchema = z
  .object({
    id: uuid,
    accountId: uuid,
    kind: accountMovementKindSchema,
    /** El sentido del dinero respecto de la cuenta. */
    direction: cashDirectionSchema,
    currency: cashCurrencySchema,
    amountMinor: minorAmountSchema,
    /** Cuánto cambió el saldo, con signo: en tarjeta y deuda una salida lo sube. */
    balanceChangeMinor: minorAmountSchema,
    fxRateToPyg: z.string(),
    amountPyg: minorAmountSchema,
    concept: z.string(),
    /** Siempre la lleva, salvo las patas de una transferencia entre cuentas (WP-T03). */
    category: movementCategoryRefSchema.nullable(),
    /** El vínculo de la transferencia de la que es una pata (o de su inverso); `null` si no lo es. */
    transferId: uuid.nullable(),
    /** El pago a proveedor del que nace (o su inverso); `null` si no es de uno (WP-T05). */
    supplierPaymentId: uuid.nullable(),
    /** El cobro del que nace (venta o seña, WP-T04): no se anula a mano. `null` si no es de uno. */
    paymentId: uuid.nullable(),
    /**
     * El pedido del cobro, la devolución o la seña de la que nace (WP-T06b); `null` si no es de uno o
     * si la seña no está ligada a ningún pedido.
     */
    saleOrderId: uuid.nullable(),
    /** La orden de compra del pago a proveedor del que nace (WP-T06b); `null` si no es de uno. */
    purchaseOrderId: uuid.nullable(),
    /** El comprobante de un gasto o ingreso manual (número o enlace), si se anotó (WP-T05). */
    reference: z.string().nullable(),
    cashSessionId: uuid.nullable(),
    reversesMovementId: uuid.nullable(),
    reversedByMovementId: uuid.nullable(),
    occurredAt: z.iso.datetime(),
    createdAt: z.iso.datetime(),
    createdBy: uuid,
  })
  .strict();
export type AccountMovementDto = z.infer<typeof accountMovementSchema>;

export const listAccountsInput = z.object({ includeArchived: z.boolean().optional() }).strict();
export const listAccountsOutput = z.object({ items: z.array(accountSchema) }).strict();

export const accountByIdInput = z.object({ id: uuid }).strict();

/** El extracto de una cuenta, lo más reciente primero, filtrable por fecha (`from` incluida). */
export const listAccountMovementsInput = paginationInputSchema
  .extend({
    accountId: uuid,
    from: z.iso.datetime().optional(),
    to: z.iso.datetime().optional(),
    categoryId: uuid.optional(),
    /** Solo el dinero de un pedido: su cobro, sus devoluciones y sus señas (WP-T06b). */
    saleOrderId: uuid.optional(),
    /** Solo el dinero de una seña: lo recibido, la comisión y lo devuelto. */
    depositId: uuid.optional(),
    /** Solo los pagos de una orden de compra y sus anulaciones. */
    purchaseOrderId: uuid.optional(),
  })
  .strict();
export type ListAccountMovementsInput = z.infer<typeof listAccountMovementsInput>;
export const listAccountMovementsOutput = paginatedOutputSchema(accountMovementSchema);

/**
 * Crear una cuenta (RN-TES-01). Sin `chartAccountId`, la cuenta contable por defecto de su tipo. El
 * saldo inicial se registra como un movimiento; en tarjeta y deuda es lo que se debe. Con
 * `change: "decrease"` es negativo: un banco sobregirado o una tarjeta con saldo a favor.
 */
export const createAccountInput = z
  .object({
    name: accountName,
    type: accountTypeSchema,
    currency: cashCurrencySchema,
    chartAccountId: uuid.optional(),
    openingBalance: z
      .object({
        amountMinor: positiveMinorInput,
        change: z.enum(["increase", "decrease"]).optional(),
        fxRateToPyg: fxRateInputSchema.nullable().optional(),
      })
      .strict()
      .optional(),
  })
  .strict();
export type CreateAccountInput = z.infer<typeof createAccountInput>;

/**
 * La moneda no cambia. El tipo se corrige solo entre tipos de la misma naturaleza: pasar de un
 * activo a una deuda cambiaría el sentido de todo el historial.
 */
export const updateAccountInput = z
  .object({
    id: uuid,
    name: accountName.optional(),
    type: accountTypeSchema.optional(),
    chartAccountId: uuid.optional(),
  })
  .strict();
export type UpdateAccountInput = z.infer<typeof updateAccountInput>;

/** Ajuste manual con motivo: `increase` sube el saldo (en una deuda, lo que se debe). */
export const adjustAccountInput = z
  .object({
    accountId: uuid,
    change: z.enum(["increase", "decrease"]),
    amountMinor: positiveMinorInput,
    fxRateToPyg: fxRateInputSchema.nullable().optional(),
    reason,
  })
  .strict();
export type AdjustAccountInput = z.infer<typeof adjustAccountInput>;

/** Corregir un movimiento registrando su inverso (RN-TES-02). */
export const reverseAccountMovementInput = z.object({ movementId: uuid, reason }).strict();
export type ReverseAccountMovementInput = z.infer<typeof reverseAccountMovementInput>;
