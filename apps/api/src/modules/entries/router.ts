import { accountMovementSchema, createEntryInput } from "@joda/contracts";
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

function requireDeps(deps: service.EntriesServiceDeps | null): service.EntriesServiceDeps {
  if (deps === null) {
    throw toTRPCError(appError("INTERNAL", 500, "El servidor no tiene el reloj configurado."));
  }
  return deps;
}

export function entriesStaff(ctx: RequestContext): service.EntriesContext {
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

// El permiso es el de la política de 0061: registrar egresos e ingresos manuales con
// `accounting.entry:write` (dueño y encargado; la base pide además leer cuentas). El vendedor no lo
// tiene: recibe 404 (api-conventions §4.3).
const ENTRY = { permission: "accounting.entry:write" } as const;

/** Egresos e ingresos manuales de las cuentas (WP-T05). */
export function createEntriesRouter(
  db: PrismaClient | null,
  deps: service.EntriesServiceDeps | null,
) {
  return router({
    // Mueve plata: acepta `Idempotency-Key` (api-conventions §5).
    create: staffProcedure
      .meta(ENTRY)
      .input(createEntryInput)
      .output(accountMovementSchema)
      .mutation(({ ctx, input }) =>
        service.createEntry(
          requireDb(db),
          entriesStaff(ctx),
          input,
          requireDeps(deps),
          buildIdempotencyRequest(ctx.req, input),
        ),
      ),
  });
}
