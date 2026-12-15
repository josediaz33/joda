import type { MovementCategoryDto } from "@joda/contracts";
import { isProtectedCategory, type SystemCategoryCode } from "@joda/domain";
import type { CategoryRow } from "./repository.js";

export function toCategory(row: CategoryRow): MovementCategoryDto {
  const code = row.system_code as SystemCategoryCode | null;
  return {
    id: row.id,
    name: row.name,
    direction: row.direction as MovementCategoryDto["direction"],
    code,
    isProtected: isProtectedCategory(code),
    isActive: row.deactivated_at === null,
  };
}
