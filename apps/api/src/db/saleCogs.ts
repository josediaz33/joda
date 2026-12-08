import type { TenantTx } from "./withTenantTx.js";

/**
 * Origen de una fila de COGS (`sale_cogs_entries.source`, 0053). La política de INSERT ata cada uno
 * a su permiso: `confirm` a `sales.order:write`, `decant` a `inventory.decant:execute` y `refund` a
 * `sales.order:refund`. El signo lo fija un CHECK: `confirm` y `decant` suman, `refund` resta.
 */
export type SaleCogsSource = "confirm" | "decant" | "refund";

export interface SaleCogsEntry {
  readonly lineId: string;
  /** Con signo: positivo para `confirm`/`decant`, negativo para `refund`. Nunca cero. */
  readonly cogsPyg: bigint;
}

/**
 * Registra el costo de lo vendido de las líneas de un pedido (WP-B11g, RN-VTA-13). El COGS no se
 * actualiza: se agrega una fila por hecho, y el de una línea es la suma de sus filas (el del pedido,
 * la de sus líneas).
 *
 * SIN `RETURNING` y sin leer la tabla, a propósito: quien escribe el costo (el vendedor al confirmar,
 * el depósito al ejecutar un decant) no lo puede leer (`sales.cogs:read`), y con RLS un `RETURNING` o
 * un `UPDATE ... WHERE` evalúan la política de lectura. Las filas en cero no se escriben (el CHECK las
 * rechaza: una línea de decant queda en cero al confirmar). La FK compuesta (línea, pedido, tenant)
 * rechaza una línea que no es de ese pedido. Una sola sentencia para todas las líneas.
 */
export async function insertSaleCogsEntries(
  tx: TenantTx,
  tenantId: string,
  saleOrderId: string,
  source: SaleCogsSource,
  entries: readonly SaleCogsEntry[],
): Promise<number> {
  const nonZero = entries.filter((entry) => entry.cogsPyg !== 0n);
  if (nonZero.length === 0) return 0;
  return tx.$executeRaw`
    INSERT INTO app.sale_cogs_entries (tenant_id, sale_order_id, sale_order_line_id, cogs_pyg, source)
    SELECT ${tenantId}::uuid, ${saleOrderId}::uuid, v.line_id, v.cogs, ${source}
      FROM unnest(${nonZero.map((entry) => entry.lineId)}::uuid[],
                  ${nonZero.map((entry) => entry.cogsPyg)}::bigint[]) AS v(line_id, cogs)`;
}
