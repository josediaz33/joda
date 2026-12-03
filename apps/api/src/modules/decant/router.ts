import {
  adminDecantAvailabilitySchema,
  adminDecantWorkOrderSchema,
  cancelDecantInput,
  cancelDecantOutput,
  decantAvailabilityInput,
  executeDecantInput,
  executeDecantOutput,
  listDecantOrdersInput,
  listDecantOrdersOutput,
  listUndeliveredDecantSalesInput,
  listUndeliveredDecantSalesOutput,
  planDecantInput,
  planDecantOutput,
  startDecantInput,
} from "@joda/contracts";
import type { PrismaClient } from "@joda/db";
import { appError, toTRPCError } from "../../middleware/errorMapper.js";
import { router, staffProcedure } from "../../trpc/trpc.js";
import * as decantService from "./service.js";
import type { DecantServiceDeps } from "./service.js";

/** `db === null` solo pasa en apps/api/src/trpc/router.test.ts (WP-C01), mismo criterio que requireDb de modules/inventory/router.ts. */
function requireDb(db: PrismaClient | null): PrismaClient {
  if (db === null) {
    throw toTRPCError(
      appError("INTERNAL", 500, "El servidor no tiene la base de datos configurada."),
    );
  }
  return db;
}

/** Igual que `requireDb`: las dependencias son `null` solo cuando no hay `authDeps` (router.test.ts). */
function requireDeps(deps: DecantServiceDeps | null): DecantServiceDeps {
  if (deps === null) {
    throw toTRPCError(appError("INTERNAL", 500, "El servidor no tiene el reloj configurado."));
  }
  return deps;
}

// `execute` exige `inventory.decant:execute` porque es el permiso que la
// política de escritura de `inventory_movements` (WP-B11d) pide para los
// movimientos de la ejecución (docs/security-spec.md §3.1). `start` no escribe
// movimientos: lleva el mismo permiso para que tomar y ejecutar una orden sea
// trabajo de un mismo rol (el operador de fraccionamiento).
//
// `plan` exige `inventory.decant:plan` y SOLO ese (WP-C19, decisión de José del
// 2026-10-07): lo reciben el vendedor y el depósito por seed, y el vendedor
// planifica sin `inventory.stock:read` porque lee los lotes por
// `app.list_decant_plan_lots`, que no devuelve costos. Es el permiso con el
// que la política de `stock_reservations` (0041) deja reservar `decant_hold`.
// La cola solo lee: el mismo permiso que ver saldos y lotes.
const EXECUTE = { permission: "inventory.decant:execute" } as const;
const PLAN = { permission: "inventory.decant:plan" } as const;
const READ = { permission: "inventory.stock:read" } as const;

/**
 * Se monta bajo `inventory` (`inventory.decant.*`): el fraccionamiento es una
 * transformación de inventario (ADR-009, ADR-010). El dominio dice que el
 * decant tiene DOS momentos y acá son procedimientos distintos: `plan` (el
 * compromiso: crea la orden, no consume) y `execute` (la merma real y los
 * movimientos definitivos), con `start` entre medio (RN-EST-03).
 */
export function createDecantRouter(db: PrismaClient | null, deps: DecantServiceDeps | null) {
  return router({
    plan: staffProcedure
      .meta(PLAN)
      .input(planDecantInput)
      .output(planDecantOutput)
      .mutation(({ ctx, input }) =>
        decantService.planWorkOrder(requireDb(db), requireDeps(deps), ctx, input),
      ),
    start: staffProcedure
      .meta(EXECUTE)
      .input(startDecantInput)
      .output(adminDecantWorkOrderSchema)
      .mutation(({ ctx, input }) => decantService.startWorkOrder(requireDb(db), ctx, input)),
    execute: staffProcedure
      .meta(EXECUTE)
      .input(executeDecantInput)
      .output(executeDecantOutput)
      .mutation(({ ctx, input }) =>
        decantService.executeWorkOrder(requireDb(db), requireDeps(deps), ctx, input),
      ),
    // Cancelar es deshacer el compromiso de `plan` (RN-EST-03, WP-C13c): lleva el MISMO
    // permiso que lo creó, `inventory.decant:plan`, y no el de ejecutar. Lo tienen el
    // dueño, el encargado, el vendedor y el depósito; el depósito, que ejecuta, también
    // planifica. Soltar las reservas `decant_hold` pide `plan` o `execute` (0041): quien
    // pasa este permiso siempre puede soltarlas. Una `done` no se cancela, con cualquier permiso.
    cancel: staffProcedure
      .meta(PLAN)
      .input(cancelDecantInput)
      .output(cancelDecantOutput)
      .mutation(({ ctx, input }) =>
        decantService.cancelWorkOrder(requireDb(db), requireDeps(deps), ctx, input),
      ),
    // Cuántos decants de una variante bajo pedido se pueden prometer hoy (RN-FRA-06, WP-C13d).
    // Es de quien vende un decant: el mismo permiso que planificar, sin `inventory.stock:read`
    // (la respuesta no trae costos). Solo lee: no bloquea ni reserva.
    availability: staffProcedure
      .meta(PLAN)
      .input(decantAvailabilityInput)
      .output(adminDecantAvailabilitySchema)
      .query(({ ctx, input }) => decantService.getDecantAvailability(requireDb(db), ctx, input)),
    // Las ventas cobradas cuya línea de decant quedó sin orden activa (WP-C13i, decisión de José,
    // 2026-12-02): lo que hay que replanificar o reembolsar tras cancelar la orden de una venta
    // `paid`. El mismo permiso que planificar y cancelar: es de quien tiene que actuar sobre
    // ellas, y la respuesta no trae costos.
    undeliveredSales: staffProcedure
      .meta(PLAN)
      .input(listUndeliveredDecantSalesInput)
      .output(listUndeliveredDecantSalesOutput)
      .query(({ ctx }) => decantService.listUndeliveredDecantSales(requireDb(db), ctx)),
    list: staffProcedure
      .meta(READ)
      .input(listDecantOrdersInput)
      .output(listDecantOrdersOutput)
      .query(({ ctx, input }) => decantService.listDecantOrders(requireDb(db), ctx, input)),
  });
}
