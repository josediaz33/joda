// Inicio del admin (WP-E15; docs/security-spec.md §3, docs/api-conventions.md §3 y §7).
//
// Tres respuestas, tres permisos y tres esquemas distintos, no uno con campos opcionales:
//   · `dashboard.sales`      `sales.order:read`      ventas. SIN costos ni márgenes.
//   · `dashboard.margin`     `sales.cogs:read`       costo, margen bruto y total vendido del mes (solo
//                                                    dueño y encargado).
//   · `dashboard.inventory`  `inventory.stock:read`  productos, frascos sellados y stock bajo. SIN costos.
//
// Los importes viajan como string y los días son fechas calendario de America/Asuncion.
import { z } from "zod";
import { pygAmountSchema } from "./shared/index.js";

/** Días que muestra el gráfico de ventas, contando hoy. */
export const DASHBOARD_DAYS = 7;
export const DASHBOARD_RECENT_SALES = 5;
export const DASHBOARD_LOW_STOCK_ITEMS = 5;

const uuid = z.uuid();
const count = z.number().int().nonnegative();
/** Cantidad de stock como decimal en texto («12», «7.5»); puede ser negativa (reservas sobre el saldo). */
const quantity = z.string().regex(/^-?\d+(\.\d+)?$/);

export const dashboardInput = z.object({}).strict();

// ---------------------------------------------------------------------
// Ventas: sin ningún campo de costo (test de claves prohibidas en dashboard.test.ts).
// ---------------------------------------------------------------------
export const dashboardSalesTotalSchema = z.object({ count, totalPyg: pygAmountSchema }).strict();

export const dashboardSalesDaySchema = z
  .object({ date: z.iso.date(), count, totalPyg: pygAmountSchema })
  .strict();

export const dashboardRecentSaleSchema = z
  .object({
    id: uuid,
    code: z.string(),
    customerName: z.string().nullable(),
    totalPyg: pygAmountSchema,
    confirmedAt: z.iso.datetime(),
  })
  .strict();

export const dashboardSalesSchema = z
  .object({
    /** Hoy en America/Asuncion: el último de `days`. */
    date: z.iso.date(),
    today: dashboardSalesTotalSchema,
    /** Pedidos que esperan el pago ahora, sin importar de qué día son. */
    awaitingPayment: dashboardSalesTotalSchema,
    /** Los últimos 7 días en orden, también los que no vendieron nada. */
    days: z.array(dashboardSalesDaySchema).length(DASHBOARD_DAYS),
    recent: z.array(dashboardRecentSaleSchema).max(DASHBOARD_RECENT_SALES),
  })
  .strict();
export type DashboardSalesDto = z.infer<typeof dashboardSalesSchema>;

// ---------------------------------------------------------------------
// Margen bruto (docs/domain-rules.md RN-VTA-06: `line_total − vat − cogs`).
// ---------------------------------------------------------------------
export const dashboardMarginTotalSchema = z
  .object({
    /** Ventas sin IVA de las ventas con el costo completo. */
    netSalesPyg: pygAmountSchema,
    cogsPyg: pygAmountSchema,
    /** `netSalesPyg − cogsPyg`; negativo si se vendió bajo el costo. */
    grossMarginPyg: pygAmountSchema,
    /** Ventas que quedan FUERA de los tres importes: un decant sin fraccionar todavía no tiene costo. */
    pendingCostSales: count,
  })
  .strict();

export const dashboardMarginDaySchema = z
  .object({ date: z.iso.date(), grossMarginPyg: pygAmountSchema, pendingCostSales: count })
  .strict();

export const dashboardMarginSchema = z
  .object({
    date: z.iso.date(),
    today: dashboardMarginTotalSchema,
    month: dashboardMarginTotalSchema,
    /** Todo lo cobrado del mes, con IVA: acá y no en `dashboard.sales`, que lee también el vendedor. */
    monthSales: dashboardSalesTotalSchema,
    days: z.array(dashboardMarginDaySchema).length(DASHBOARD_DAYS),
  })
  .strict();
export type DashboardMarginDto = z.infer<typeof dashboardMarginSchema>;

// ---------------------------------------------------------------------
// Inventario: cantidades, sin costos.
// ---------------------------------------------------------------------
export const dashboardLowStockItemSchema = z
  .object({
    variantId: uuid,
    sku: z.string(),
    productName: z.string(),
    uom: z.enum(["unit", "ml"]),
    available: quantity,
    minStockAlert: quantity,
  })
  .strict();

export const dashboardInventorySchema = z
  .object({
    activeProducts: count,
    /** Frascos sellados en stock (saldo, sin descontar reservas). */
    sealedUnits: quantity,
    lowStock: z
      .object({
        /** Variantes con stock mínimo cargado: sin ninguna, no hay nada que vigilar. */
        monitored: count,
        total: count,
        /** Las más faltantes primero. */
        items: z.array(dashboardLowStockItemSchema).max(DASHBOARD_LOW_STOCK_ITEMS),
      })
      .strict(),
  })
  .strict();
export type DashboardInventoryDto = z.infer<typeof dashboardInventorySchema>;
