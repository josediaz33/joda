// Caja y arqueo (WP-C22; RF-CTB-02, docs/domain-rules.md RN-CAJ-01…05).
//
// Un solo DTO, el administrativo: la caja es de `accounting.cashbox:*` (dueño y encargado) y no
// tiene vista pública. No lleva costos, proveedores ni márgenes; el test de este archivo verifica
// que rechaza atributos ajenos.
//
// El dinero viaja como string de enteros en la unidad menor de su moneda (docs/api-conventions.md
// §3): guaraníes enteros en los campos `…Pyg` y centavos de dólar en los `…UsdMinor`. El tipo de
// cambio, como el decimal de la base (`fx_rate`, hasta 8 decimales).
import { z } from "zod";
import { movementCategoryRefSchema } from "./movementCategoryRef.js";
import { paginatedOutputSchema, paginationInputSchema, pygAmountSchema } from "./shared/index.js";

const uuid = z.uuid();

export const CASH_CURRENCIES = ["PYG", "USD"] as const;
export const cashCurrencySchema = z.enum(CASH_CURRENCIES);
export type CashCurrencyDto = z.infer<typeof cashCurrencySchema>;

export const CASH_DIRECTIONS = ["in", "out"] as const;
export const cashDirectionSchema = z.enum(CASH_DIRECTIONS);

export const CASH_SESSION_STATUSES = ["open", "closed"] as const;
export const cashSessionStatusSchema = z.enum(CASH_SESSION_STATUSES);

export const MAX_CASH_CONCEPT_LENGTH = 200;
export const MAX_CASH_CLOSING_NOTE_LENGTH = 500;

/** Importe que entra a la API, en la unidad menor: entero sin ceros a la izquierda, hasta 15 dígitos (bajo 2^53). */
const nonNegativeMinorInput = z.string().regex(/^(0|[1-9]\d{0,14})$/);
/**
 * Importe de un movimiento: hasta 14 dígitos. Con el tipo de cambio acotado de abajo, el snapshot en
 * guaraníes (importe × cambio / 100) queda bajo 10^18, dentro de un bigint: un importe que lo
 * desbordaba daba un 500 de la base en vez de un 400 de validación.
 */
const positiveMinorInput = z.string().regex(/^[1-9]\d{0,13}$/);

/** Fondo o contado en dólares: puede valuarse su diferencia, así que la misma cota de 14 dígitos. */
const nonNegativeUsdMinorInput = z.string().regex(/^(0|[1-9]\d{0,13})$/);

/**
 * Tipo de cambio a guaraníes: decimal positivo de hasta 6 enteros (menos de Gs. 1.000.000 por dólar)
 * y 8 decimales (`fx_rate` de la base). La cota es de validación, no de negocio: un cambio de más
 * de seis cifras es un error de tipeo (el dólar ronda los 7.300), y sin ella el snapshot
 * desbordaría un bigint (decisión provisional, `docs/decisiones/WP-C22.md`).
 */
export const fxRateInputSchema = z
  .string()
  .regex(/^\d{1,6}(\.\d{1,8})?$/)
  .refine((value) => /[1-9]/.test(value), "El tipo de cambio tiene que ser positivo.");

const minorAmountSchema = z.string().regex(/^-?\d+$/, "el importe debe ser un entero en string");

export const cashMovementSchema = z
  .object({
    id: uuid,
    direction: cashDirectionSchema,
    currency: cashCurrencySchema,
    /** En la unidad menor de `currency`. */
    amountMinor: minorAmountSchema,
    fxRateToPyg: z.string(),
    /** Snapshot en guaraníes, calculado una vez al registrar (RN-DIN-04). */
    amountPyg: pygAmountSchema,
    concept: z.string(),
    category: movementCategoryRefSchema.nullable(),
    createdAt: z.iso.datetime(),
    createdBy: uuid,
  })
  .strict();
export type CashMovementDto = z.infer<typeof cashMovementSchema>;

const cashSessionFields = {
  id: uuid,
  status: cashSessionStatusSchema,
  openingPyg: pygAmountSchema,
  openingUsdMinor: minorAmountSchema,
  openedAt: z.iso.datetime(),
  openedBy: uuid,
  /** Abierta: el esperado de ahora, derivado del fondo y los movimientos. Cerrada: el del arqueo. */
  expectedPyg: pygAmountSchema,
  expectedUsdMinor: minorAmountSchema,
  /** Del arqueo: `null` mientras la sesión está abierta. Diferencia = contado − esperado. */
  countedPyg: pygAmountSchema.nullable(),
  countedUsdMinor: minorAmountSchema.nullable(),
  differencePyg: pygAmountSchema.nullable(),
  differenceUsdMinor: minorAmountSchema.nullable(),
  closedAt: z.iso.datetime().nullable(),
  closedBy: uuid.nullable(),
  closingNote: z.string().nullable(),
  /** Por qué el fondo difería del saldo de la caja al abrir. */
  openingNote: z.string().nullable(),
  /** Cambio con el que se valuó la diferencia en dólares, si la hubo. */
  openingFxRateToPyg: z.string().nullable(),
  closingFxRateToPyg: z.string().nullable(),
};

/** Una sesión con sus movimientos (la abierta, o una cerrada por id). */
export const cashSessionSchema = z
  .object({ ...cashSessionFields, movements: z.array(cashMovementSchema) })
  .strict();
export type CashSessionDto = z.infer<typeof cashSessionSchema>;

/** Una sesión en el historial de arqueos: sin la lista de movimientos. */
export const cashSessionSummarySchema = z
  .object({ ...cashSessionFields, movementCount: z.number().int().nonnegative() })
  .strict();
export type CashSessionSummaryDto = z.infer<typeof cashSessionSummarySchema>;

/**
 * La sesión abierta del tenant, o `null` si la caja está cerrada (RN-CAJ-01: a lo sumo una).
 * `bookCash` es el efectivo que dicen los libros: contra eso se compara el fondo al abrir.
 */
export const currentCashSessionOutput = z
  .object({
    session: cashSessionSchema.nullable(),
    bookCash: z.object({ pyg: pygAmountSchema, usdMinor: minorAmountSchema }).strict(),
  })
  .strict();

export const cashSessionByIdInput = z.object({ id: uuid }).strict();

export const listCashSessionsInput = paginationInputSchema;
export const listCashSessionsOutput = paginatedOutputSchema(cashSessionSummarySchema);

const countNote = z.string().trim().min(1).max(MAX_CASH_CLOSING_NOTE_LENGTH).nullable().optional();

/**
 * Abrir la caja con el fondo contado en cada moneda (RN-CAJ-01). Si difiere del efectivo de los
 * libros, la nota es obligatoria y, si la diferencia es en dólares, también el tipo de cambio.
 */
export const openCashSessionInput = z
  .object({
    openingPyg: nonNegativeMinorInput,
    openingUsdMinor: nonNegativeUsdMinorInput,
    note: countNote,
    fxRateToPyg: fxRateInputSchema.nullable().optional(),
  })
  .strict();
export type OpenCashSessionInput = z.infer<typeof openCashSessionInput>;

/**
 * Registrar una entrada o salida de efectivo (RN-CAJ-02). En dólares el tipo de cambio es
 * obligatorio; en guaraníes no se manda. El concepto es obligatorio: un movimiento de plata sin
 * motivo no se puede auditar.
 */
export const recordCashMovementInput = z
  .object({
    sessionId: uuid,
    direction: cashDirectionSchema,
    currency: cashCurrencySchema,
    amountMinor: positiveMinorInput,
    fxRateToPyg: fxRateInputSchema.nullable().optional(),
    concept: z.string().trim().min(1).max(MAX_CASH_CONCEPT_LENGTH),
    /** WP-T02: sin categoría, «Otro ingreso» u «Otro egreso» según el sentido (RN-TES-08). */
    categoryId: uuid.optional(),
  })
  .strict();
export type RecordCashMovementInput = z.infer<typeof recordCashMovementInput>;

/** Cerrar la caja con el arqueo: lo contado en cada moneda y, si no cuadra, la nota (RN-CAJ-04). */
export const closeCashSessionInput = z
  .object({
    sessionId: uuid,
    countedPyg: nonNegativeMinorInput,
    countedUsdMinor: nonNegativeUsdMinorInput,
    note: countNote,
    /** Obligatorio si el arqueo en dólares no cuadra; si cuadra, no se manda. */
    fxRateToPyg: fxRateInputSchema.nullable().optional(),
  })
  .strict();
export type CloseCashSessionInput = z.infer<typeof closeCashSessionInput>;
