import {
  dashboardInput,
  dashboardInventorySchema,
  dashboardMarginSchema,
  dashboardSalesSchema,
} from "@joda/contracts";
import type { PrismaClient } from "@joda/db";
import { appError, toTRPCError } from "../../middleware/errorMapper.js";
import type { RequestContext } from "../../trpc/context.js";
import { router, staffProcedure } from "../../trpc/trpc.js";
import type { TenantTxContext } from "../../db/withTenantTx.js";
import * as service from "./service.js";

function requireDb(db: PrismaClient | null): PrismaClient {
  if (!db)
    throw toTRPCError(
      appError("INTERNAL", 500, "El servidor no tiene la base de datos configurada."),
    );
  return db;
}

function requireDeps(deps: service.DashboardServiceDeps | null): service.DashboardServiceDeps {
  if (deps === null) {
    throw toTRPCError(appError("INTERNAL", 500, "El servidor no tiene el reloj configurado."));
  }
  return deps;
}

function staff(ctx: RequestContext): TenantTxContext {
  if (ctx.audience === "staff" && ctx.userId && ctx.tenantId && ctx.sessionId)
    return {
      userId: ctx.userId,
      tenantId: ctx.tenantId,
      audience: "staff",
      sessionId: ctx.sessionId,
    };
  throw toTRPCError(
    appError("UNAUTHENTICATED_SESSION_EXPIRED", 401, "Necesitás una sesión de personal."),
  );
}

// Un procedimiento por permiso (WP-E15): quien no lo tiene recibe 404, o 403 si ya tiene algún otro
// de los módulos que exige (docs/api-conventions.md §9.2), no una respuesta recortada.
export function createDashboardRouter(
  db: PrismaClient | null,
  deps: service.DashboardServiceDeps | null,
) {
  return router({
    sales: staffProcedure
      .meta({ permission: "sales.order:read" })
      .input(dashboardInput)
      .output(dashboardSalesSchema)
      .query(({ ctx }) => service.getSales(requireDb(db), staff(ctx), requireDeps(deps))),
    // Costo, margen y total del mes: dueño y encargado. El servicio exige además `sales.order:read`.
    margin: staffProcedure
      .meta({ permission: "sales.cogs:read", additionalPermissionModules: ["sales.order"] })
      .input(dashboardInput)
      .output(dashboardMarginSchema)
      .query(({ ctx }) => service.getMargin(requireDb(db), staff(ctx), requireDeps(deps))),
    inventory: staffProcedure
      .meta({ permission: "inventory.stock:read" })
      .input(dashboardInput)
      .output(dashboardInventorySchema)
      .query(({ ctx }) => service.getInventory(requireDb(db), staff(ctx))),
  });
}
