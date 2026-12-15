import type { Prisma } from "@joda/db";
import type { TenantTx } from "../../db/withTenantTx.js";

// Categorías de movimiento (WP-T02, `0058_movement_categories.sql`). Cada acceso conserva el
// predicado `tenant_id` (api.md, «Verificación de pertenencia»). Las escrituras van con SQL crudo
// parametrizado, así el SQLSTATE de una guarda llega estructurado al mapeador.

export type CategoryRow = Prisma.movement_categoriesGetPayload<object>;

export const listCategories = (
  tx: TenantTx,
  tenantId: string,
  includeInactive: boolean,
): Promise<CategoryRow[]> =>
  tx.movement_categories.findMany({
    where: { tenant_id: tenantId, ...(!includeInactive && { deactivated_at: null }) },
    orderBy: [{ name: "asc" }, { id: "asc" }],
  });

export const findCategory = (tx: TenantTx, tenantId: string, id: string) =>
  tx.movement_categories.findFirst({ where: { id, tenant_id: tenantId } });

/**
 * Bloquea la categoría (`FOR UPDATE`) antes de decidir. Todo movimiento la toma `FOR SHARE` en su
 * guarda: con este bloqueo no entra ninguno con ella hasta el commit. Es la única fila que toma.
 */
export async function lockCategory(tx: TenantTx, tenantId: string, id: string): Promise<boolean> {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM app.movement_categories
     WHERE id = ${id}::uuid AND tenant_id = ${tenantId}::uuid FOR UPDATE`;
  return rows.length === 1;
}

export async function insertCategory(
  tx: TenantTx,
  input: {
    tenantId: string;
    userId: string;
    name: string;
    direction: string;
    createdAt: Date;
  },
): Promise<string> {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    INSERT INTO app.movement_categories (tenant_id, name, direction, created_at, created_by)
    VALUES (${input.tenantId}::uuid, ${input.name}, ${input.direction}, ${input.createdAt},
            ${input.userId}::uuid)
    RETURNING id`;
  return rows[0]!.id;
}

export async function renameCategory(
  tx: TenantTx,
  input: { tenantId: string; id: string; name: string },
): Promise<void> {
  await tx.$executeRaw`
    UPDATE app.movement_categories SET name = ${input.name}
     WHERE id = ${input.id}::uuid AND tenant_id = ${input.tenantId}::uuid`;
}

/** `deactivatedAt` y `deactivatedBy` van juntos: los dos para desactivar, ninguno para reactivar. */
export async function setDeactivated(
  tx: TenantTx,
  input: {
    tenantId: string;
    id: string;
    deactivatedAt: Date | null;
    deactivatedBy: string | null;
  },
): Promise<void> {
  await tx.$executeRaw`
    UPDATE app.movement_categories
       SET deactivated_at = ${input.deactivatedAt}, deactivated_by = ${input.deactivatedBy}::uuid
     WHERE id = ${input.id}::uuid AND tenant_id = ${input.tenantId}::uuid`;
}
