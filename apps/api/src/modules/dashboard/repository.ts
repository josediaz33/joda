// Lecturas del inicio del admin (WP-E15). Solo SELECT: nada acá bloquea ni escribe.
// Cada consulta lleva su predicado de `tenant_id` además de RLS (mismo criterio que sales/repository.ts).
//
// El día de una venta es el de `confirmed_at` (cuando se confirmó el pago) en America/Asuncion, y la
// conversión la hace la base: el instante «ahora» entra del reloj inyectado, nunca `now()` ni `Date`.
// Los importes salen como texto desde `sum()` (numeric exacto) y se leen como `bigint`.
import { Prisma } from "@joda/db";
import { COLLECTED_SALE_STATUSES } from "@joda/domain";
import type { TenantTx } from "../../db/withTenantTx.js";

const ZONE = "America/Asuncion";

const collected = Prisma.join(
  COLLECTED_SALE_STATUSES.map((status) => Prisma.sql`${status}::app.sale_order_status`),
);

/**
 * Un día por fila, desde el 1 del mes o desde hace seis días (lo que empiece antes) hasta hoy,
 * también los días sin ventas. `in_week` y `in_month` dicen a qué total suma cada uno.
 */
const calendar = (now: Date, days: number) => Prisma.sql`
  today AS (SELECT (${now}::timestamptz AT TIME ZONE ${ZONE})::date AS d),
  calendar AS (
    SELECT g::date AS day,
           g::date > t.d - ${days}::int AS in_week,
           g::date >= date_trunc('month', t.d)::date AS in_month
      FROM today t,
           generate_series(
             LEAST(t.d - (${days}::int - 1), date_trunc('month', t.d)::date)::timestamp,
             t.d::timestamp,
             interval '1 day'
           ) g
  )`;

/** Las ventas cobradas del calendario: el rango se filtra por instante, con la medianoche de Asunción. */
const collectedSales = (tenantId: string) => Prisma.sql`
  sales AS (
    SELECT o.id, o.tenant_id, o.total_pyg, (o.confirmed_at AT TIME ZONE ${ZONE})::date AS day
      FROM app.sale_orders o
     WHERE o.tenant_id = ${tenantId}::uuid
       AND o.status IN (${collected})
       AND o.confirmed_at >= (SELECT min(day)::timestamp AT TIME ZONE ${ZONE} FROM calendar)
       AND o.confirmed_at < (SELECT (max(day) + 1)::timestamp AT TIME ZONE ${ZONE} FROM calendar)
  )`;

export interface SalesDayRow {
  readonly day: string;
  readonly sales: number;
  readonly total_pyg: string;
}

export const salesByDay = (tx: TenantTx, tenantId: string, now: Date, days: number) =>
  tx.$queryRaw<SalesDayRow[]>`
    WITH ${calendar(now, days)}, ${collectedSales(tenantId)}
    SELECT c.day::text AS day,
           count(s.id)::int AS sales,
           COALESCE(sum(s.total_pyg), 0)::text AS total_pyg
      FROM calendar c
      LEFT JOIN sales s ON s.day = c.day
     WHERE c.in_week
     GROUP BY c.day
     ORDER BY c.day`;

export interface MarginDayRow {
  readonly day: string;
  readonly in_week: boolean;
  readonly in_month: boolean;
  readonly sales: number;
  readonly total_pyg: string;
  readonly pending_cost_sales: number;
  readonly net_sales_pyg: string;
  readonly cogs_pyg: string;
}

/**
 * Venta sin IVA (`line_total − vat`, RN-VTA-06) y costo de lo vendido (`sale_cogs_entries`, RN-COS-05)
 * por día. Una venta con una línea de decant SIN fraccionar todavía no tiene todo su costo (RN-VTA-12):
 * queda fuera de los dos importes y se cuenta aparte, para no mostrar como margen lo que es costo.
 */
export const marginByDay = (tx: TenantTx, tenantId: string, now: Date, days: number) =>
  tx.$queryRaw<MarginDayRow[]>`
    WITH ${calendar(now, days)}, ${collectedSales(tenantId)},
    costed AS (
      SELECT s.day, s.total_pyg,
             EXISTS (
               SELECT 1
                 FROM app.sale_order_lines l
                 JOIN app.product_variants v ON v.id = l.variant_id AND v.tenant_id = l.tenant_id
                WHERE l.sale_order_id = s.id AND l.tenant_id = s.tenant_id
                  AND (v.production_mode = 'made_to_order'
                       OR EXISTS (SELECT 1 FROM app.decant_work_orders w
                                   WHERE w.tenant_id = l.tenant_id AND w.sale_order_line_id = l.id))
                  AND NOT EXISTS (SELECT 1 FROM app.decant_work_orders w
                                   WHERE w.tenant_id = l.tenant_id AND w.sale_order_line_id = l.id
                                     AND w.status = 'done')
             ) AS cost_pending,
             (SELECT COALESCE(sum(l.line_total_pyg - l.vat_pyg), 0) FROM app.sale_order_lines l
               WHERE l.sale_order_id = s.id AND l.tenant_id = s.tenant_id) AS net_pyg,
             (SELECT COALESCE(sum(e.cogs_pyg), 0) FROM app.sale_cogs_entries e
               WHERE e.sale_order_id = s.id AND e.tenant_id = s.tenant_id) AS cogs_pyg
        FROM sales s
    )
    SELECT c.day::text AS day, c.in_week, c.in_month,
           count(k.day)::int AS sales,
           COALESCE(sum(k.total_pyg), 0)::text AS total_pyg,
           (count(*) FILTER (WHERE k.cost_pending))::int AS pending_cost_sales,
           COALESCE(sum(k.net_pyg) FILTER (WHERE NOT k.cost_pending), 0)::text AS net_sales_pyg,
           COALESCE(sum(k.cogs_pyg) FILTER (WHERE NOT k.cost_pending), 0)::text AS cogs_pyg
      FROM calendar c
      LEFT JOIN costed k ON k.day = c.day
     GROUP BY c.day, c.in_week, c.in_month
     ORDER BY c.day`;

export const awaitingPayment = (tx: TenantTx, tenantId: string) =>
  tx.sale_orders.aggregate({
    where: { tenant_id: tenantId, status: "awaiting_payment" },
    _count: { _all: true },
    _sum: { total_pyg: true },
  });

/** Las últimas cobradas, por la fecha del cobro. Sin costos: solo se piden estas columnas. */
export const recentSales = (tx: TenantTx, tenantId: string, take: number) =>
  tx.sale_orders.findMany({
    where: {
      tenant_id: tenantId,
      status: { in: [...COLLECTED_SALE_STATUSES] },
      confirmed_at: { not: null },
    },
    orderBy: [{ confirmed_at: "desc" }, { id: "desc" }],
    take,
    select: {
      id: true,
      code: true,
      total_pyg: true,
      confirmed_at: true,
      customers: { select: { full_name: true } },
    },
  });

export const countActiveProducts = (tx: TenantTx, tenantId: string) =>
  tx.products.count({ where: { tenant_id: tenantId, status: "active" } });

export async function sealedUnitsOnHand(tx: TenantTx, tenantId: string): Promise<string> {
  const rows = await tx.$queryRaw<{ units: string }[]>`
    SELECT trim_scale(COALESCE(sum(b.on_hand), 0))::text AS units
      FROM app.inventory_balances b
      JOIN app.product_variants v ON v.id = b.variant_id AND v.tenant_id = b.tenant_id
     WHERE b.tenant_id = ${tenantId}::uuid AND v.variant_type = 'sealed'`;
  return rows[0]!.units;
}

/**
 * Las variantes que el stock mínimo vigila: con `min_stock_alert` cargado, de un producto activo y
 * que se tienen en stock (un decant bajo pedido no tiene saldo propio: sale del granel).
 */
const monitored = (tenantId: string) => Prisma.sql`
  app.product_variants v
  JOIN app.products p ON p.id = v.product_id AND p.tenant_id = v.tenant_id AND p.status = 'active'
  LEFT JOIN app.v_stock_available s ON s.variant_id = v.id AND s.tenant_id = v.tenant_id
 WHERE v.tenant_id = ${tenantId}::uuid
   AND v.min_stock_alert IS NOT NULL
   AND v.production_mode <> 'made_to_order'`;

export async function countMonitoredVariants(tx: TenantTx, tenantId: string): Promise<number> {
  const rows = await tx.$queryRaw<{ n: number }[]>`
    SELECT count(*)::int AS n FROM ${monitored(tenantId)}`;
  return rows[0]!.n;
}

export interface LowStockRow {
  readonly variant_id: string;
  readonly sku: string;
  readonly product_name: string;
  readonly uom: "unit" | "ml";
  readonly available: string;
  readonly min_stock_alert: string;
  readonly total: number;
}

/** RF-INV-11: las que cayeron POR DEBAJO de su mínimo (disponible = saldo − reservas − retenidas). */
export const lowStock = (tx: TenantTx, tenantId: string, take: number) =>
  tx.$queryRaw<LowStockRow[]>`
    SELECT v.id AS variant_id, v.sku::text AS sku, p.name AS product_name, v.uom::text AS uom,
           trim_scale(COALESCE(s.available, 0))::text AS available,
           trim_scale(v.min_stock_alert)::text AS min_stock_alert,
           (count(*) OVER ())::int AS total
      FROM ${monitored(tenantId)}
       AND COALESCE(s.available, 0) < v.min_stock_alert
     ORDER BY COALESCE(s.available, 0) - v.min_stock_alert, p.name, v.sku, v.id
     LIMIT ${take}::int`;
