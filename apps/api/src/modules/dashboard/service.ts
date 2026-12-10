// Inicio del admin (WP-E15): tres lecturas, cada una con su permiso (router.ts). Solo lee.
import {
  DASHBOARD_DAYS,
  DASHBOARD_LOW_STOCK_ITEMS,
  DASHBOARD_RECENT_SALES,
  type DashboardInventoryDto,
  type DashboardMarginDto,
  type DashboardSalesDto,
} from "@joda/contracts";
import type { PrismaClient } from "@joda/db";
import type { Clock } from "@joda/domain";
import { withTenantTx, type TenantTx, type TenantTxContext } from "../../db/withTenantTx.js";
import { toTRPCError } from "../../middleware/errorMapper.js";
import { FORBIDDEN_ERROR, NOT_FOUND_ERROR } from "../../trpc/trpc.js";
import { sessionHasPermission } from "../sales/repository.js";
import * as repo from "./repository.js";

export interface DashboardServiceDeps {
  readonly clock: Clock;
}

const sum = <Row>(rows: readonly Row[], of: (row: Row) => bigint): bigint =>
  rows.reduce((total, row) => total + of(row), 0n);

/** Hoy es el último día del calendario que arma la consulta: la fecha sale de la base, en Asunción. */
const todayOf = <Row extends { readonly day: string }>(rows: readonly Row[]): Row => rows.at(-1)!;

export async function getSales(
  db: PrismaClient,
  ctx: TenantTxContext,
  deps: DashboardServiceDeps,
): Promise<DashboardSalesDto> {
  return withTenantTx(db, ctx, async (tx) => {
    const rows = await repo.salesByDay(tx, ctx.tenantId, deps.clock.now(), DASHBOARD_DAYS);
    const pending = await repo.awaitingPayment(tx, ctx.tenantId);
    const recent = await repo.recentSales(tx, ctx.tenantId, DASHBOARD_RECENT_SALES);

    const today = todayOf(rows);
    return {
      date: today.day,
      today: { count: today.sales, totalPyg: today.total_pyg },
      awaitingPayment: {
        count: pending._count._all,
        totalPyg: (pending._sum.total_pyg ?? 0n).toString(),
      },
      days: rows.map((row) => ({ date: row.day, count: row.sales, totalPyg: row.total_pyg })),
      recent: recent.map((row) => ({
        id: row.id,
        code: row.code,
        customerName: row.customers?.full_name ?? null,
        totalPyg: row.total_pyg.toString(),
        confirmedAt: row.confirmed_at!.toISOString(),
      })),
    };
  });
}

/**
 * El margen exige DOS permisos: `sales.cogs:read` (el del procedimiento) y `sales.order:read`, y los
 * dos se vuelven a comprobar en la transacción con la función que usan las políticas. Sin esto, un
 * permiso recién revocado y todavía en el caché daría cero filas de costo por RLS y la respuesta
 * mostraría la venta entera como margen. Con uno de los dos es 403 y sin ninguno 404 (§9.2).
 */
async function assertCanReadMargin(tx: TenantTx): Promise<void> {
  const costs = await sessionHasPermission(tx, "sales.cogs:read");
  const orders = await sessionHasPermission(tx, "sales.order:read");
  if (costs && orders) return;
  throw toTRPCError(costs || orders ? FORBIDDEN_ERROR : NOT_FOUND_ERROR);
}

function marginTotal(rows: readonly repo.MarginDayRow[]): DashboardMarginDto["month"] {
  const net = sum(rows, (row) => BigInt(row.net_sales_pyg));
  const cogs = sum(rows, (row) => BigInt(row.cogs_pyg));
  return {
    netSalesPyg: net.toString(),
    cogsPyg: cogs.toString(),
    grossMarginPyg: (net - cogs).toString(),
    pendingCostSales: rows.reduce((total, row) => total + row.pending_cost_sales, 0),
  };
}

export async function getMargin(
  db: PrismaClient,
  ctx: TenantTxContext,
  deps: DashboardServiceDeps,
): Promise<DashboardMarginDto> {
  return withTenantTx(db, ctx, async (tx) => {
    await assertCanReadMargin(tx);
    const rows = await repo.marginByDay(tx, ctx.tenantId, deps.clock.now(), DASHBOARD_DAYS);
    const today = todayOf(rows);
    const month = rows.filter((row) => row.in_month);
    return {
      date: today.day,
      today: marginTotal([today]),
      month: marginTotal(month),
      monthSales: {
        count: month.reduce((total, row) => total + row.sales, 0),
        totalPyg: sum(month, (row) => BigInt(row.total_pyg)).toString(),
      },
      days: rows
        .filter((row) => row.in_week)
        .map((row) => ({
          date: row.day,
          grossMarginPyg: marginTotal([row]).grossMarginPyg,
          pendingCostSales: row.pending_cost_sales,
        })),
    };
  });
}

export async function getInventory(
  db: PrismaClient,
  ctx: TenantTxContext,
): Promise<DashboardInventoryDto> {
  return withTenantTx(db, ctx, async (tx) => {
    const activeProducts = await repo.countActiveProducts(tx, ctx.tenantId);
    const sealedUnits = await repo.sealedUnitsOnHand(tx, ctx.tenantId);
    const monitored = await repo.countMonitoredVariants(tx, ctx.tenantId);
    const low = await repo.lowStock(tx, ctx.tenantId, DASHBOARD_LOW_STOCK_ITEMS);
    return {
      activeProducts,
      sealedUnits,
      lowStock: {
        monitored,
        total: low[0]?.total ?? 0,
        items: low.map((row) => ({
          variantId: row.variant_id,
          sku: row.sku,
          productName: row.product_name,
          uom: row.uom,
          available: row.available,
          minStockAlert: row.min_stock_alert,
        })),
      },
    };
  });
}
