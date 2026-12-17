// Categorías de los movimientos de dinero (WP-T02; docs/domain-rules.md RN-TES-08).
//
// Una categoría tiene un sentido (ingreso `in` o egreso `out`) y, si el sistema la conoce, un código
// estable: los reportes identifican por él el retiro y la devolución personal, aunque alguien la
// renombre. La base repite cada regla (`0058_movement_categories.sql`).
import { err, ok, type Result } from "../shared/result.js";
import type { CashDirection } from "./cashbox.js";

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
export type SystemCategoryCode = (typeof SYSTEM_CATEGORY_CODES)[number];

/** Las que escribe el sistema: se renombran, pero no se desactivan. */
const PROTECTED_CODES: ReadonlySet<SystemCategoryCode> = new Set([
  "sale",
  "sale_refund",
  "deposit",
  "deposit_refund",
  "restock",
  "shipping",
  "fees",
  "personal_withdrawal",
  "personal_return",
  "other_income",
  "other_expense",
  "balance",
]);

/**
 * Las que escribe el cobro (WP-T04): no se eligen a mano en un movimiento común (WP-T05). Espejo del
 * guarda `app.set_account_movement_category` (`0061`). Reservada también es «Saldos y ajustes».
 */
const CHARGE_CODES: ReadonlySet<SystemCategoryCode> = new Set([
  "sale_refund",
  "deposit",
  "deposit_refund",
]);

/** RN-TES-08 · espejo de `app.movement_category_is_protected`. */
export function isProtectedCategory(code: SystemCategoryCode | null): boolean {
  return code !== null && PROTECTED_CODES.has(code);
}

export interface CategoryState {
  /** `null` en las que crea el negocio. */
  readonly code: SystemCategoryCode | null;
  /** `null` solo en «Saldos y ajustes» (`balance`). */
  readonly direction: CashDirection | null;
  readonly active: boolean;
}

export type CategoryError =
  | { readonly code: "CATEGORY_RESERVED" }
  | { readonly code: "CATEGORY_DIRECTION_MISMATCH" }
  | { readonly code: "CATEGORY_INACTIVE" }
  | { readonly code: "CATEGORY_PROTECTED" };

/**
 * RN-TES-08 · si una persona puede poner esta categoría a un movimiento que registra: «Saldos y
 * ajustes» es del sistema (saldo inicial, ajuste y diferencias de caja) y las tres del cobro
 * (devolución de venta, seña recibida y su devolución) las escribe el cobro; el sentido coincide con
 * el del movimiento y está activa.
 */
export function checkChosenCategory(
  category: CategoryState,
  direction: CashDirection,
): Result<void, CategoryError> {
  if (category.code === "balance" || (category.code !== null && CHARGE_CODES.has(category.code))) {
    return err({ code: "CATEGORY_RESERVED" });
  }
  if (category.direction !== direction) return err({ code: "CATEGORY_DIRECTION_MISMATCH" });
  if (!category.active) return err({ code: "CATEGORY_INACTIVE" });
  return ok(undefined);
}

/** RN-TES-08 · desactivar una categoría. */
export function checkCategoryDeactivation(category: CategoryState): Result<void, CategoryError> {
  return isProtectedCategory(category.code) ? err({ code: "CATEGORY_PROTECTED" }) : ok(undefined);
}
