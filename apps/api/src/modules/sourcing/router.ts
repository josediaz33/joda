import {
  convertSourcingScenarioInput,
  convertSourcingScenarioOutput,
  createSourcingScenarioInput,
  listSourcingScenariosInput,
  listSourcingScenariosOutput,
  removeSourcingScenarioOutput,
  sourcingScenarioByIdInput,
  sourcingScenarioSchema,
} from "@joda/contracts";
import type { PrismaClient } from "@joda/db";
import { appError, toTRPCError } from "../../middleware/errorMapper.js";
import { buildIdempotencyRequest } from "../../middleware/idempotency.js";
import type { RequestContext } from "../../trpc/context.js";
import { router, staffProcedure } from "../../trpc/trpc.js";
import * as service from "./service.js";

function requireDb(db: PrismaClient | null): PrismaClient {
  if (!db)
    throw toTRPCError(
      appError("INTERNAL", 500, "El servidor no tiene la base de datos configurada."),
    );
  return db;
}
function staff(ctx: RequestContext): service.SourcingContext {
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

const READ = { permission: "market.sourcing:read" } as const;
const WRITE = { permission: "market.sourcing:write" } as const;

/**
 * Sourcing (WP-C16b, RF-SRC-01/02/05), montado en `market.sourcing.*`. Sin esquema público: costos y
 * márgenes de proveedor son solo administrativos. La comparación (`market.sourcing.compare`) sigue en
 * el cliente: ver docs/decisiones-provisionales.md.
 */
export function createSourcingRouter(db: PrismaClient | null) {
  return router({
    list: staffProcedure
      .meta(READ)
      .input(listSourcingScenariosInput)
      .output(listSourcingScenariosOutput)
      .query(({ ctx, input }) => service.listScenarios(requireDb(db), staff(ctx), input)),
    byId: staffProcedure
      .meta(READ)
      .input(sourcingScenarioByIdInput)
      .output(sourcingScenarioSchema)
      .query(({ ctx, input }) => service.getScenario(requireDb(db), staff(ctx), input.id)),
    create: staffProcedure
      .meta(WRITE)
      .input(createSourcingScenarioInput)
      .output(sourcingScenarioSchema)
      .mutation(({ ctx, input }) => service.createScenario(requireDb(db), staff(ctx), input)),
    remove: staffProcedure
      .meta(WRITE)
      .input(sourcingScenarioByIdInput)
      .output(removeSourcingScenarioOutput)
      .mutation(async ({ ctx, input }) => {
        await service.removeScenario(requireDb(db), staff(ctx), input.id);
        return { ok: true as const };
      }),
    // Irreversible: acepta `Idempotency-Key` (docs/api-conventions.md §5). El servicio pide además
    // `market.purchase_order:write` y `:read`, porque la conversión crea una orden; por eso el gate
    // cuenta también esos módulos (y `market.supplier`, porque pide `market.supplier:read` siempre):
    // sin ningún permiso de los tres es 404, con alguno de los dos y sin el exacto es 403 (api-conventions §9.2).
    convert: staffProcedure
      .meta({ ...WRITE, additionalPermissionModules: ["market.purchase_order", "market.supplier"] })
      .input(convertSourcingScenarioInput)
      .output(convertSourcingScenarioOutput)
      .mutation(({ ctx, input }) =>
        service.convertScenario(
          requireDb(db),
          staff(ctx),
          input,
          buildIdempotencyRequest(ctx.req, input),
        ),
      ),
  });
}
