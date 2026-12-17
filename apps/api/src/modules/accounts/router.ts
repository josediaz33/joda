import {
  accountByIdInput,
  accountOptionsOutput,
  accountSchema,
  adjustAccountInput,
  createAccountInput,
  listCollectionFeeRatesOutput,
  listAccountMovementsInput,
  listAccountMovementsOutput,
  listAccountsInput,
  listAccountsOutput,
  reverseAccountMovementInput,
  setCollectionFeeRateInput,
  updateAccountInput,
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

function requireDeps(deps: service.AccountsServiceDeps | null): service.AccountsServiceDeps {
  if (deps === null) {
    throw toTRPCError(appError("INTERNAL", 500, "El servidor no tiene el reloj configurado."));
  }
  return deps;
}

function staff(ctx: RequestContext): service.AccountsContext {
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

// Los permisos son los de las políticas de 0057: saldos y extractos con `accounting.account:read`
// (dueño y encargado) y administrar con `accounting.account:write` (dueño). `options` es la lista
// sin saldos de quien cobra (`sales.order:write`). Sin permiso, 404 (api-conventions §4.3).
const READ = { permission: "accounting.account:read" } as const;
const WRITE = { permission: "accounting.account:write" } as const;
const COLLECT = { permission: "sales.order:write" } as const;

/** Cuentas de dinero (WP-T01). */
export function createAccountsRouter(
  db: PrismaClient | null,
  deps: service.AccountsServiceDeps | null,
) {
  return router({
    list: staffProcedure
      .meta(READ)
      .input(listAccountsInput)
      .output(listAccountsOutput)
      .query(({ ctx, input }) =>
        service.listAccounts(requireDb(db), staff(ctx), {
          ...(input.includeArchived !== undefined && { includeArchived: input.includeArchived }),
        }),
      ),
    byId: staffProcedure
      .meta(READ)
      .input(accountByIdInput)
      .output(accountSchema)
      .query(({ ctx, input }) => service.getAccount(requireDb(db), staff(ctx), input.id)),
    movements: staffProcedure
      .meta(READ)
      .input(listAccountMovementsInput)
      .output(listAccountMovementsOutput)
      .query(({ ctx, input }) => service.listAccountMovements(requireDb(db), staff(ctx), input)),
    options: staffProcedure
      .meta(COLLECT)
      .output(accountOptionsOutput)
      .query(({ ctx }) => service.listAccountOptions(requireDb(db), staff(ctx))),
    // La comisión de cada medio de cobro (WP-T04): la leen dueño y encargado, la fija el dueño.
    feeRates: staffProcedure
      .meta(READ)
      .output(listCollectionFeeRatesOutput)
      .query(({ ctx }) => service.listFeeRates(requireDb(db), staff(ctx))),
    setFeeRate: staffProcedure
      .meta(WRITE)
      .input(setCollectionFeeRateInput)
      .output(listCollectionFeeRatesOutput)
      .mutation(({ ctx, input }) =>
        service.setFeeRate(
          requireDb(db),
          staff(ctx),
          input,
          requireDeps(deps),
          buildIdempotencyRequest(ctx.req, input),
        ),
      ),
    // Toda mutación de cuentas acepta `Idempotency-Key` (api-conventions §5).
    create: staffProcedure
      .meta(WRITE)
      .input(createAccountInput)
      .output(accountSchema)
      .mutation(({ ctx, input }) =>
        service.createAccount(
          requireDb(db),
          staff(ctx),
          input,
          requireDeps(deps),
          buildIdempotencyRequest(ctx.req, input),
        ),
      ),
    update: staffProcedure
      .meta(WRITE)
      .input(updateAccountInput)
      .output(accountSchema)
      .mutation(({ ctx, input }) =>
        service.updateAccount(
          requireDb(db),
          staff(ctx),
          input,
          buildIdempotencyRequest(ctx.req, input),
        ),
      ),
    archive: staffProcedure
      .meta(WRITE)
      .input(accountByIdInput)
      .output(accountSchema)
      .mutation(({ ctx, input }) =>
        service.setAccountArchived(
          requireDb(db),
          staff(ctx),
          { id: input.id, archived: true },
          requireDeps(deps),
          buildIdempotencyRequest(ctx.req, input),
        ),
      ),
    restore: staffProcedure
      .meta(WRITE)
      .input(accountByIdInput)
      .output(accountSchema)
      .mutation(({ ctx, input }) =>
        service.setAccountArchived(
          requireDb(db),
          staff(ctx),
          { id: input.id, archived: false },
          requireDeps(deps),
          buildIdempotencyRequest(ctx.req, input),
        ),
      ),
    adjust: staffProcedure
      .meta(WRITE)
      .input(adjustAccountInput)
      .output(accountSchema)
      .mutation(({ ctx, input }) =>
        service.adjustAccount(
          requireDb(db),
          staff(ctx),
          input,
          requireDeps(deps),
          buildIdempotencyRequest(ctx.req, input),
        ),
      ),
    reverseMovement: staffProcedure
      .meta(WRITE)
      .input(reverseAccountMovementInput)
      .output(accountSchema)
      .mutation(({ ctx, input }) =>
        service.reverseMovement(
          requireDb(db),
          staff(ctx),
          input,
          requireDeps(deps),
          buildIdempotencyRequest(ctx.req, input),
        ),
      ),
  });
}
