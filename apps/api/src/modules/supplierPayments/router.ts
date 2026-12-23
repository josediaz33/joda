import {
  createSupplierPaymentInput,
  orderPaymentsInput,
  orderPaymentsSchema,
  reverseSupplierPaymentInput,
} from "@joda/contracts";
import type { PrismaClient } from "@joda/db";
import { appError, toTRPCError } from "../../middleware/errorMapper.js";
import { buildIdempotencyRequest } from "../../middleware/idempotency.js";
import { router, staffProcedure } from "../../trpc/trpc.js";
import { entriesStaff } from "../entries/router.js";
import * as service from "./service.js";

function requireDb(db: PrismaClient | null): PrismaClient {
  if (!db)
    throw toTRPCError(
      appError("INTERNAL", 500, "El servidor no tiene la base de datos configurada."),
    );
  return db;
}

function requireDeps(
  deps: service.SupplierPaymentsServiceDeps | null,
): service.SupplierPaymentsServiceDeps {
  if (deps === null) {
    throw toTRPCError(appError("INTERNAL", 500, "El servidor no tiene el reloj configurado."));
  }
  return deps;
}

// Los permisos son los de las políticas de 0061: pagar con `accounting.entry:write` (dueño y
// encargado; la base pide además leer cuentas y leer órdenes), anular con `accounting.account:write`
// (el dueño) y ver lo pagado de una orden con `accounting.account:read`. El vendedor no tiene ninguno:
// recibe 404 (api-conventions §4.3).
const PAY = { permission: "accounting.entry:write" } as const;
const REVERSE = { permission: "accounting.account:write" } as const;
const READ = { permission: "accounting.account:read" } as const;

/** Pagos a proveedor ligados a la orden de compra (WP-T05). */
export function createSupplierPaymentsRouter(
  db: PrismaClient | null,
  deps: service.SupplierPaymentsServiceDeps | null,
) {
  return router({
    byOrder: staffProcedure
      .meta(READ)
      .input(orderPaymentsInput)
      .output(orderPaymentsSchema)
      .query(({ ctx, input }) =>
        service.getOrderPayments(requireDb(db), entriesStaff(ctx), input.purchaseOrderId),
      ),
    // Mueven plata: aceptan `Idempotency-Key` (api-conventions §5).
    create: staffProcedure
      .meta(PAY)
      .input(createSupplierPaymentInput)
      .output(orderPaymentsSchema)
      .mutation(({ ctx, input }) =>
        service.createSupplierPayment(
          requireDb(db),
          entriesStaff(ctx),
          input,
          requireDeps(deps),
          buildIdempotencyRequest(ctx.req, input),
        ),
      ),
    reverse: staffProcedure
      .meta(REVERSE)
      .input(reverseSupplierPaymentInput)
      .output(orderPaymentsSchema)
      .mutation(({ ctx, input }) =>
        service.reverseSupplierPayment(
          requireDb(db),
          entriesStaff(ctx),
          input,
          requireDeps(deps),
          buildIdempotencyRequest(ctx.req, input),
        ),
      ),
  });
}
