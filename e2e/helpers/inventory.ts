import { findLotIdByCode } from "../../scripts/dev/lib/database.mjs";
import { readE2eDatabaseUrl } from "../../scripts/dev/lib/e2eEnv.mjs";
import {
  INVENTORY_FIXTURE_BULK_LOT_CODE,
  INVENTORY_FIXTURE_SEALED_LOT_CODE,
} from "../../scripts/dev/lib/sampleData.mjs";
import { apiAs } from "./api";

export { INVENTORY_FIXTURE_BULK_LOT_CODE, INVENTORY_FIXTURE_SEALED_LOT_CODE };

/** Lo que la siembra deja en el lote de granel del humo (scripts/dev/lib/sampleData.mjs): 50 ml. */
const FIXTURE_BULK_ML = 50;

/**
 * El id de un lote de la muestra por su código. La API todavía no lista lotes (WP-C27), así que
 * es lo único del humo que lee la base directamente (solo lectura, y solo la de esta máquina:
 * `readE2eDatabaseUrl` aplica las barandas del entorno local).
 */
export async function fixtureLotId(lotCode: string): Promise<string> {
  const lotId: string | null = await findLotIdByCode(readE2eDatabaseUrl(), lotCode);
  if (lotId === null) {
    throw new Error(
      `No existe el lote ${lotCode}: corré \`pnpm dev:seed\` (o \`pnpm dev:setup\`) para sembrarlo.`,
    );
  }
  return lotId;
}

/** El saldo y el estado de un lote, leídos por la API (el mismo `inventory.lot.history` que usa la pantalla). */
export async function lotState(lotId: string): Promise<{ onHand: number; status: string }> {
  const owner = await apiAs("owner");
  const history: { lot: { onHand: number; status: string } } = await owner.query(
    "inventory.lot.history",
    { lotId },
  );
  return { onHand: history.lot.onHand, status: history.lot.status };
}

/**
 * Deja el granel del humo en sus 50 ml, con un ajuste que cubre la diferencia (el ledger es
 * append-only: no se borra nada, se compensa). Se llama antes y después de cada corrida, así una
 * corrida cortada a la mitad no deja un saldo que el siguiente no espera, y el humo se puede
 * repetir sin que el lote crezca ni se agote. Devuelve lo que repuso (0 si ya estaba bien).
 *
 * Mismas limitaciones que `restoreSmokeBulk` (e2e/helpers/decants.ts): leer y ajustar no es
 * atómico; no aplica a CI, que corre un solo humo sobre una base nueva.
 */
export async function restoreInventoryFixture(): Promise<number> {
  const lotId = await fixtureLotId(INVENTORY_FIXTURE_BULK_LOT_CODE);
  const { onHand } = await lotState(lotId);
  const missing = Math.round((FIXTURE_BULK_ML - onHand) * 1000) / 1000;
  if (missing === 0) return 0;
  const owner = await apiAs("owner");
  await owner.mutation("inventory.adjustment.create", {
    lotId,
    qty: missing,
    reason: "Humo e2e: reposición del granel de inventario a sus 50 ml",
  });
  return missing;
}
