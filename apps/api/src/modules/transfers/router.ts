import {
  createTransferInput,
  reverseTransferInput,
  transferByIdInput,
  transferSchema,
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

function requireDeps(deps: service.TransfersServiceDeps | null): service.TransfersServiceDeps {
  if (deps === null) {
    throw toTRPCError(appError("INTERNAL", 500, "El servidor no tiene el reloj configurado."));
  }
  return deps;
}

function staff(ctx: RequestContext): service.TransfersContext {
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

// Los permisos son los de las políticas de 0059: transferir y anular con `accounting.transfer:write`
// (dueño y encargado) y leer una transferencia con `accounting.account:read`. El vendedor no tiene
// ninguno: recibe 404 (api-conventions §4.3).
const TRANSFER = { permission: "accounting.transfer:write" } as const;
const READ = { permission: "accounting.account:read" } as const;

/** Transferencias entre cuentas propias (WP-T03). */
export function createTransfersRouter(
  db: PrismaClient | null,
  deps: service.TransfersServiceDeps | null,
) {
  return router({
    byId: staffProcedure
      .meta(READ)
      .input(transferByIdInput)
      .output(transferSchema)
      .query(({ ctx, input }) => service.getTransfer(requireDb(db), staff(ctx), input.id)),
    // Mueven plata: aceptan `Idempotency-Key` (api-conventions §5).
    create: staffProcedure
      .meta(TRANSFER)
      .input(createTransferInput)
      .output(transferSchema)
      .mutation(({ ctx, input }) =>
        service.createTransfer(
          requireDb(db),
          staff(ctx),
          input,
          requireDeps(deps),
          buildIdempotencyRequest(ctx.req, input),
        ),
      ),
    reverse: staffProcedure
      .meta(TRANSFER)
      .input(reverseTransferInput)
      .output(transferSchema)
      .mutation(({ ctx, input }) =>
        service.reverseTransfer(
          requireDb(db),
          staff(ctx),
          input,
          requireDeps(deps),
          buildIdempotencyRequest(ctx.req, input),
        ),
      ),
  });
}
