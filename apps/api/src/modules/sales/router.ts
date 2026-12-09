import {
  applyCustomerDepositInput,
  confirmSaleOrderInput,
  createCustomerDepositInput,
  createSaleOrderInput,
  customerDepositByIdInput,
  customerDepositSchema,
  listCustomerDepositsInput,
  listCustomerDepositsOutput,
  listAvailableSerialUnitsInput,
  listAvailableSerialUnitsOutput,
  listSaleOrdersInput,
  listSaleOrdersOutput,
  listSalesChannelsOutput,
  refundCustomerDepositInput,
  refundSaleOrderInput,
  removeSaleOrderOutput,
  saleOrderByIdInput,
  saleOrderSchema,
  searchSaleCustomersInput,
  searchSaleCustomersOutput,
  transitionSaleOrderInput,
  unlinkCustomerDepositInput,
} from "@joda/contracts";
import type { PrismaClient } from "@joda/db";
import { appError, toTRPCError } from "../../middleware/errorMapper.js";
import { buildIdempotencyRequest } from "../../middleware/idempotency.js";
import { router, staffProcedure } from "../../trpc/trpc.js";
import type { RequestContext } from "../../trpc/context.js";
import * as depositService from "./depositService.js";
import * as pickerService from "./pickerService.js";
import * as service from "./service.js";

function requireDb(db: PrismaClient | null): PrismaClient {
  if (!db)
    throw toTRPCError(
      appError("INTERNAL", 500, "El servidor no tiene la base de datos configurada."),
    );
  return db;
}

/** Igual que `requireDb`: las dependencias son `null` solo cuando no hay `authDeps` (router.test.ts). */
function requireDeps(deps: service.SalesServiceDeps | null): service.SalesServiceDeps {
  if (deps === null) {
    throw toTRPCError(appError("INTERNAL", 500, "El servidor no tiene el reloj configurado."));
  }
  return deps;
}

function staff(ctx: RequestContext): service.SalesContext {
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

// El permiso de escritura es el que la política de DELETE de `sale_orders`
// (0034) y el mapeo de WP-B11 piden: si alguien lo cambia acá sin cambiar la
// política, el endpoint y la base dejan de coincidir.
const READ = { permission: "sales.order:read" } as const;
const WRITE = { permission: "sales.order:write" } as const;
// Anular y devolver el inventario es de quien puede reembolsar (dueño y encargado), no del vendedor:
// es el permiso del movimiento `return_in` (0034) y de sus capas (0039).
const REFUND = { permission: "sales.order:refund" } as const;
// Señas (WP-C20): leer, y registrar, aplicar y desvincular con el permiso de las políticas de 0030 y 0044.
const DEPOSIT_READ = { permission: "accounting.deposit:read" } as const;
const DEPOSIT_WRITE = { permission: "accounting.deposit:write" } as const;

export function createSalesRouter(db: PrismaClient | null, deps: service.SalesServiceDeps | null) {
  return router({
    // Los canales son de solo lectura y los ve quien ve pedidos: el `channelId` de
    // `sales.order.create` sale de acá. Sin entrada (los del tenant de la sesión).
    channel: router({
      list: staffProcedure
        .meta(READ)
        .output(listSalesChannelsOutput)
        .query(({ ctx }) => service.listChannels(requireDb(db), staff(ctx))),
    }),
    // Lo que elige quien arma el pedido (WP-E08c): el cliente por buscador y el reloj de una lista.
    // El permiso es el de crear el pedido, no `inventory.stock:read`: el vendedor no lo tiene, y por
    // eso la respuesta es un esquema propio, sin lote ni costo. Sin ningún permiso de `sales.order`,
    // 404; con solo `sales.order:read`, 403 (regla de módulo, docs/api-conventions.md §9.2).
    customer: router({
      search: staffProcedure
        .meta(WRITE)
        .input(searchSaleCustomersInput)
        .output(searchSaleCustomersOutput)
        .query(({ ctx, input }) => pickerService.searchCustomers(requireDb(db), staff(ctx), input)),
    }),
    serial: router({
      available: staffProcedure
        .meta(WRITE)
        .input(listAvailableSerialUnitsInput)
        .output(listAvailableSerialUnitsOutput)
        .query(({ ctx, input }) =>
          pickerService.listAvailableSerialUnits(requireDb(db), staff(ctx), input),
        ),
    }),
    order: router({
      list: staffProcedure
        .meta(READ)
        .input(listSaleOrdersInput)
        .output(listSaleOrdersOutput)
        .query(({ ctx, input }) => service.listOrders(requireDb(db), staff(ctx), input)),
      byId: staffProcedure
        .meta(READ)
        .input(saleOrderByIdInput)
        .output(saleOrderSchema)
        .query(({ ctx, input }) => service.getOrder(requireDb(db), staff(ctx), input.id)),
      create: staffProcedure
        .meta(WRITE)
        .input(createSaleOrderInput)
        .output(saleOrderSchema)
        .mutation(({ ctx, input }) =>
          service.createOrder(requireDb(db), staff(ctx), input, requireDeps(deps)),
        ),
      remove: staffProcedure
        .meta(WRITE)
        .input(saleOrderByIdInput)
        .output(removeSaleOrderOutput)
        .mutation(async ({ ctx, input }) => {
          await service.removeOrder(requireDb(db), staff(ctx), input.id);
          return { ok: true as const };
        }),
      transition: staffProcedure
        .meta(WRITE)
        .input(transitionSaleOrderInput)
        .output(saleOrderSchema)
        .mutation(({ ctx, input }) =>
          service.transitionOrder(requireDb(db), staff(ctx), input, requireDeps(deps)),
        ),
      // Confirmar el pago consume el inventario: irreversible, así que acepta
      // `Idempotency-Key` (docs/api-conventions.md §5). El permiso es el de
      // escribir ventas: es el que la política de INSERT de `inventory_movements`
      // pide para el movimiento `sale` (0034) y `app.list_sale_allocation_lots`
      // chequea adentro (0042).
      confirm: staffProcedure
        .meta(WRITE)
        .input(confirmSaleOrderInput)
        .output(saleOrderSchema)
        .mutation(({ ctx, input }) =>
          service.confirmOrder(
            requireDb(db),
            staff(ctx),
            input,
            requireDeps(deps),
            buildIdempotencyRequest(ctx.req, input),
          ),
        ),
      // Anular una venta cobrada devuelve el inventario por reversión (WP-C21, RF-VTA-09): irreversible
      // como confirmar, así que acepta `Idempotency-Key` (docs/api-conventions.md §5).
      refund: staffProcedure
        .meta(REFUND)
        .input(refundSaleOrderInput)
        .output(saleOrderSchema)
        .mutation(({ ctx, input }) =>
          service.refundOrder(
            requireDb(db),
            staff(ctx),
            input,
            requireDeps(deps),
            buildIdempotencyRequest(ctx.req, input),
          ),
        ),
    }),
    deposit: router({
      list: staffProcedure
        .meta(DEPOSIT_READ)
        .input(listCustomerDepositsInput)
        .output(listCustomerDepositsOutput)
        .query(({ ctx, input }) => depositService.listDeposits(requireDb(db), staff(ctx), input)),
      byId: staffProcedure
        .meta(DEPOSIT_READ)
        .input(customerDepositByIdInput)
        .output(customerDepositSchema)
        .query(({ ctx, input }) => depositService.getDeposit(requireDb(db), staff(ctx), input.id)),
      // Recibir plata y aplicarla son efectos de dinero: aceptan `Idempotency-Key`
      // (docs/api-conventions.md §5, «aplicar seña»).
      create: staffProcedure
        .meta(DEPOSIT_WRITE)
        .input(createCustomerDepositInput)
        .output(customerDepositSchema)
        .mutation(({ ctx, input }) =>
          depositService.createDeposit(
            requireDb(db),
            staff(ctx),
            input,
            requireDeps(deps),
            buildIdempotencyRequest(ctx.req, input),
          ),
        ),
      // `apply` es palabra reservada de tRPC (no se puede nombrar un procedimiento así).
      applyToOrder: staffProcedure
        .meta(DEPOSIT_WRITE)
        .input(applyCustomerDepositInput)
        .output(customerDepositSchema)
        .mutation(({ ctx, input }) =>
          depositService.applyDeposit(
            requireDb(db),
            staff(ctx),
            input,
            requireDeps(deps),
            buildIdempotencyRequest(ctx.req, input),
          ),
        ),
      unlink: staffProcedure
        .meta(DEPOSIT_WRITE)
        .input(unlinkCustomerDepositInput)
        .output(customerDepositSchema)
        .mutation(({ ctx, input }) =>
          depositService.unlinkDeposit(requireDb(db), staff(ctx), input.id),
        ),
      // Devolver plata exige LOS DOS permisos: `sales.order:refund` acá y `accounting.deposit:write`
      // en el servicio (decisión provisional de WP-C20, docs/decisiones/WP-C20.md).
      refund: staffProcedure
        .meta(REFUND)
        .input(refundCustomerDepositInput)
        .output(customerDepositSchema)
        .mutation(({ ctx, input }) =>
          depositService.refundDepositAmount(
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
