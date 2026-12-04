import type { Prisma } from "@joda/db";
import type { TenantTx } from "../../db/withTenantTx.js";

const SCENARIO_INCLUDE = {
  sourcing_scenario_lines: {
    orderBy: [{ position: "asc" }, { id: "asc" }],
  },
} satisfies Prisma.sourcing_scenariosInclude;

export type ScenarioRow = Prisma.sourcing_scenariosGetPayload<{
  include: typeof SCENARIO_INCLUDE;
}>;
export type ScenarioLineRow = ScenarioRow["sourcing_scenario_lines"][number];

// B10 volvió restrictiva la política de aislamiento RLS; el predicado `tenant_id` se conserva en
// cada acceso (mismo criterio que `modules/market/repository.ts`).
export const findScenario = (tx: TenantTx, tenantId: string, id: string) =>
  tx.sourcing_scenarios.findFirst({
    where: { id, tenant_id: tenantId },
    include: SCENARIO_INCLUDE,
  });

export const listScenarios = (
  tx: TenantTx,
  input: { tenantId: string; cursor?: string; limit: number },
) =>
  tx.sourcing_scenarios.findMany({
    where: { tenant_id: input.tenantId },
    orderBy: [{ created_at: "desc" }, { id: "desc" }],
    ...(input.cursor && { cursor: { id: input.cursor }, skip: 1 }),
    take: input.limit + 1,
    include: SCENARIO_INCLUDE,
  });

export const findVariants = (tx: TenantTx, tenantId: string, ids: string[]) =>
  tx.product_variants.findMany({
    where: { id: { in: ids }, tenant_id: tenantId },
    select: { id: true, uom: true },
  });

export const findSuppliers = (tx: TenantTx, tenantId: string, ids: string[]) =>
  tx.suppliers.findMany({
    where: { id: { in: ids }, tenant_id: tenantId },
    select: { id: true },
  });

export async function createScenario(
  tx: TenantTx,
  data: Prisma.sourcing_scenariosUncheckedCreateInput,
  lines: Omit<Prisma.sourcing_scenario_linesUncheckedCreateInput, "scenario_id">[],
): Promise<string> {
  const row = await tx.sourcing_scenarios.create({ data, select: { id: true } });
  await tx.sourcing_scenario_lines.createMany({
    data: lines.map((line) => ({ ...line, scenario_id: row.id })),
  });
  return row.id;
}

/**
 * Toma la fila del escenario ANTES de leerla y decidir (`FOR NO KEY UPDATE`: lo bastante fuerte
 * para serializar dos conversiones o una conversión y un borrado, y sin bloquear el `KEY SHARE`
 * de quien inserta líneas). Devuelve si la fila existe para esta sesión.
 */
export async function lockScenario(tx: TenantTx, tenantId: string, id: string): Promise<boolean> {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM app.sourcing_scenarios
     WHERE id = ${id}::uuid AND tenant_id = ${tenantId}::uuid
       FOR NO KEY UPDATE`;
  return rows.length === 1;
}

/** `UPDATE ... WHERE converted_to_po_id IS NULL`: la condición viaja con la escritura (api-conventions §9.3). */
export async function markConverted(
  tx: TenantTx,
  tenantId: string,
  id: string,
  purchaseOrderId: string,
): Promise<boolean> {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    UPDATE app.sourcing_scenarios
       SET converted_to_po_id = ${purchaseOrderId}::uuid
     WHERE id = ${id}::uuid AND tenant_id = ${tenantId}::uuid AND converted_to_po_id IS NULL
    RETURNING id`;
  return rows.length === 1;
}

export const removeScenario = (tx: TenantTx, tenantId: string, id: string) =>
  tx.$executeRaw`DELETE FROM app.sourcing_scenarios WHERE id = ${id}::uuid AND tenant_id = ${tenantId}::uuid`;

export async function sessionHasPermission(tx: TenantTx, code: string): Promise<boolean> {
  const rows = await tx.$queryRaw<
    { allowed: boolean }[]
  >`SELECT app.has_permission(${code}) AS allowed`;
  return rows[0]?.allowed === true;
}
