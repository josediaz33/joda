// Categorías de movimiento (WP-T02; docs/domain-rules.md RN-TES-08).
//
// Solo hay DTO administrativo: las lee `accounting.account:read` y las administra
// `accounting.account:write`. No llevan importes ni saldos.
import { z } from "zod";
import { cashDirectionSchema } from "./cashbox.js";
import { systemCategoryCodeSchema } from "./movementCategoryRef.js";

const uuid = z.uuid();

export const MAX_CATEGORY_NAME_LENGTH = 60;
const categoryName = z.string().trim().min(1).max(MAX_CATEGORY_NAME_LENGTH);

export const movementCategorySchema = z
  .object({
    id: uuid,
    name: z.string(),
    /** Ingreso (`in`) o egreso (`out`); `null` solo en «Saldos y ajustes», que usa el sistema. */
    direction: cashDirectionSchema.nullable(),
    code: systemCategoryCodeSchema.nullable(),
    /** La escribe el sistema: se renombra, no se desactiva. */
    isProtected: z.boolean(),
    isActive: z.boolean(),
  })
  .strict();
export type MovementCategoryDto = z.infer<typeof movementCategorySchema>;

export const listMovementCategoriesInput = z
  .object({ includeInactive: z.boolean().optional() })
  .strict();
export const listMovementCategoriesOutput = z
  .object({ items: z.array(movementCategorySchema) })
  .strict();

/** El sentido se elige al crear y no cambia. */
export const createMovementCategoryInput = z
  .object({ name: categoryName, direction: cashDirectionSchema })
  .strict();
export type CreateMovementCategoryInput = z.infer<typeof createMovementCategoryInput>;

export const renameMovementCategoryInput = z.object({ id: uuid, name: categoryName }).strict();
export type RenameMovementCategoryInput = z.infer<typeof renameMovementCategoryInput>;

export const movementCategoryByIdInput = z.object({ id: uuid }).strict();
