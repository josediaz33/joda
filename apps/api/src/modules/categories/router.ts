import {
  createMovementCategoryInput,
  listMovementCategoriesInput,
  listMovementCategoriesOutput,
  movementCategoryByIdInput,
  movementCategorySchema,
  renameMovementCategoryInput,
} from "@joda/contracts";
import type { PrismaClient } from "@joda/db";
import { appError, toTRPCError } from "../../middleware/errorMapper.js";
import { buildIdempotencyRequest } from "../../middleware/idempotency.js";
import { router, staffProcedure } from "../../trpc/trpc.js";
import type { RequestContext } from "../../trpc/context.js";
import * as service from "./service.js";

function requireDb(db: PrismaClient | null): PrismaClient {
  if (!db)
    throw toTRPCError(
      appError("INTERNAL", 500, "El servidor no tiene la base de datos configurada."),
    );
  return db;
}

function requireDeps(deps: service.CategoriesServiceDeps | null): service.CategoriesServiceDeps {
  if (deps === null) {
    throw toTRPCError(appError("INTERNAL", 500, "El servidor no tiene el reloj configurado."));
  }
  return deps;
}

function staff(ctx: RequestContext): service.CategoriesContext {
  if (ctx.audience === "staff" && ctx.userId && ctx.tenantId && ctx.sessionId)
    return {
      userId: ctx.userId,
      tenantId: ctx.tenantId,
      audience: "staff",
      sessionId: ctx.sessionId,
      auditMeta: {
        ip: ctx.req.ip,
        userAgent: ctx.req.headers["user-agent"] ?? null,
        requestId: ctx.requestId,
      },
    };
  throw toTRPCError(
    appError("UNAUTHENTICATED_SESSION_EXPIRED", 401, "Necesitás una sesión de personal."),
  );
}

// Los permisos son los de las políticas de 0058: leer con `accounting.account:read` (dueño y
// encargado) y administrar con `accounting.account:write` (dueño). Sin permiso, 404.
const READ = { permission: "accounting.account:read" } as const;
const WRITE = { permission: "accounting.account:write" } as const;

/** Categorías de movimiento (WP-T02). */
export function createCategoriesRouter(
  db: PrismaClient | null,
  deps: service.CategoriesServiceDeps | null,
) {
  return router({
    list: staffProcedure
      .meta(READ)
      .input(listMovementCategoriesInput)
      .output(listMovementCategoriesOutput)
      .query(({ ctx, input }) =>
        service.listCategories(requireDb(db), staff(ctx), {
          ...(input.includeInactive !== undefined && { includeInactive: input.includeInactive }),
        }),
      ),
    // Toda mutación acepta `Idempotency-Key` (api-conventions §5).
    create: staffProcedure
      .meta(WRITE)
      .input(createMovementCategoryInput)
      .output(movementCategorySchema)
      .mutation(({ ctx, input }) =>
        service.createCategory(
          requireDb(db),
          staff(ctx),
          input,
          requireDeps(deps),
          buildIdempotencyRequest(ctx.req, input),
        ),
      ),
    rename: staffProcedure
      .meta(WRITE)
      .input(renameMovementCategoryInput)
      .output(movementCategorySchema)
      .mutation(({ ctx, input }) =>
        service.renameCategory(
          requireDb(db),
          staff(ctx),
          input,
          buildIdempotencyRequest(ctx.req, input),
        ),
      ),
    deactivate: staffProcedure
      .meta(WRITE)
      .input(movementCategoryByIdInput)
      .output(movementCategorySchema)
      .mutation(({ ctx, input }) =>
        service.setCategoryActive(
          requireDb(db),
          staff(ctx),
          { id: input.id, active: false },
          requireDeps(deps),
          buildIdempotencyRequest(ctx.req, input),
        ),
      ),
    reactivate: staffProcedure
      .meta(WRITE)
      .input(movementCategoryByIdInput)
      .output(movementCategorySchema)
      .mutation(({ ctx, input }) =>
        service.setCategoryActive(
          requireDb(db),
          staff(ctx),
          { id: input.id, active: true },
          requireDeps(deps),
          buildIdempotencyRequest(ctx.req, input),
        ),
      ),
  });
}
