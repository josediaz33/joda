// La categoría tal como acompaña a un movimiento de dinero (WP-T02, RN-TES-08). Va aparte porque la
// usan la caja y las cuentas, y `categories.ts` depende de la caja.
import { z } from "zod";

export const SYSTEM_CATEGORY_CODES = [
  "sale",
  "sale_refund",
  "deposit",
  "deposit_refund",
  "restock",
  "supplies",
  "packaging",
  "shipping",
  "services",
  "fees",
  "personal_withdrawal",
  "personal_return",
  "other_income",
  "other_expense",
  "balance",
] as const;
export const systemCategoryCodeSchema = z.enum(SYSTEM_CATEGORY_CODES);

export const movementCategoryRefSchema = z
  .object({
    id: z.uuid(),
    name: z.string(),
    /** Identidad estable de las del sistema; `null` en las que crea el negocio. */
    code: systemCategoryCodeSchema.nullable(),
  })
  .strict();
export type MovementCategoryRefDto = z.infer<typeof movementCategoryRefSchema>;
