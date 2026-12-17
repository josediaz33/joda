import {
  cashSessionByIdInput,
  cashSessionSchema,
  closeCashSessionInput,
  currentCashSessionOutput,
  listCashSessionsInput,
  listCashSessionsOutput,
  openCashSessionInput,
  recordCashMovementInput,
} from "@joda/contracts";
import type { PrismaClient } from "@joda/db";
import { appError, toTRPCError } from "../../middleware/errorMapper.js";
import { buildIdempotencyRequest } from "../../middleware/idempotency.js";
import { router, staffProcedure } from "../../trpc/trpc.js";
import type { RequestContext } from "../../trpc/context.js";
import { createAccountsRouter } from "../accounts/router.js";
import { createCategoriesRouter } from "../categories/router.js";
import { createEntriesRouter } from "../entries/router.js";
import { createSupplierPaymentsRouter } from "../supplierPayments/router.js";
import { createTransfersRouter } from "../transfers/router.js";
import * as service from "./service.js";

function requireDb(db: PrismaClient | null): PrismaClient {
  if (!db)
    throw toTRPCError(
      appError("INTERNAL", 500, "El servidor no tiene la base de datos configurada."),
    );
  return db;
}

/** Igual que `requireDb`: las dependencias son `null` solo cuando no hay `authDeps` (router.test.ts). */
function requireDeps(deps: service.CashboxServiceDeps | null): service.CashboxServiceDeps {
  if (deps === null) {
    throw toTRPCError(appError("INTERNAL", 500, "El servidor no tiene el reloj configurado."));
  }
  return deps;
}

function staff(ctx: RequestContext): service.CashboxContext {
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

// Los permisos son los de las políticas de 0054: leer con `accounting.cashbox:read`, abrir,
// registrar y cerrar con `accounting.cashbox:write`. El vendedor y el depósito no tienen ninguno de
// los dos: reciben 404 (docs/api-conventions.md §4.3).
const READ = { permission: "accounting.cashbox:read" } as const;
const WRITE = { permission: "accounting.cashbox:write" } as const;

/** Contabilidad: la caja y su arqueo (WP-C22), las cuentas de dinero (WP-T01) y sus transferencias (WP-T03). */
export function createAccountingRouter(
  db: PrismaClient | null,
  deps: service.CashboxServiceDeps | null,
) {
  return router({
    accounts: createAccountsRouter(db, deps),
    categories: createCategoriesRouter(db, deps),
    transfers: createTransfersRouter(db, deps),
    entries: createEntriesRouter(db, deps),
    supplierPayments: createSupplierPaymentsRouter(db, deps),
    cashbox: router({
      current: staffProcedure
        .meta(READ)
        .output(currentCashSessionOutput)
        .query(({ ctx }) => service.getCurrentSession(requireDb(db), staff(ctx))),
      list: staffProcedure
        .meta(READ)
        .input(listCashSessionsInput)
        .output(listCashSessionsOutput)
        .query(({ ctx, input }) => service.listSessions(requireDb(db), staff(ctx), input)),
      byId: staffProcedure
        .meta(READ)
        .input(cashSessionByIdInput)
        .output(cashSessionSchema)
        .query(({ ctx, input }) => service.getSession(requireDb(db), staff(ctx), input.id)),
      // Abrir, registrar y cerrar mueven plata: aceptan `Idempotency-Key` (docs/api-conventions.md §5).
      open: staffProcedure
        .meta(WRITE)
        .input(openCashSessionInput)
        .output(cashSessionSchema)
        .mutation(({ ctx, input }) =>
          service.openSession(
            requireDb(db),
            staff(ctx),
            input,
            requireDeps(deps),
            buildIdempotencyRequest(ctx.req, input),
          ),
        ),
      recordMovement: staffProcedure
        .meta(WRITE)
        .input(recordCashMovementInput)
        .output(cashSessionSchema)
        .mutation(({ ctx, input }) =>
          service.recordMovement(
            requireDb(db),
            staff(ctx),
            input,
            requireDeps(deps),
            buildIdempotencyRequest(ctx.req, input),
          ),
        ),
      close: staffProcedure
        .meta(WRITE)
        .input(closeCashSessionInput)
        .output(cashSessionSchema)
        .mutation(({ ctx, input }) =>
          service.closeSession(
            requireDb(db),
            staff(ctx),
            input,
            requireDeps(deps),
            buildIdempotencyRequest(ctx.req, input),
          ),
        ),
    }),
  });
}
