import { fastifyTRPCPlugin } from "@trpc/server/adapters/fastify";
import Fastify from "fastify";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { buildCreateContext } from "./context.js";
import { createAppRouter } from "./router.js";
import { router, staffProcedure, type ProcedureMeta } from "./trpc.js";

// `router._def.procedures` es un mapa PLANO (ruta con puntos → procedimiento)
// que arma `createRouterFactory` de @trpc/server al construir cada router
// anidado — no está en el tipo público de RouterDef (genérico sobre
// TRecord, la misma forma que `_def.record`, el árbol SIN aplanar), así que
// esto lee un detalle interno de la librería, con el cast mínimo para
// acceder a `_def.meta` de cada procedimiento (`any` prohibido por AGENTS.md
// salvo frontera con biblioteca sin tipos, con comentario que lo
// justifique — este es exactamente ese caso).
//
// Confirmado leyendo el runtime instalado, no solo los tipos — @trpc/server
// 11.19.0 (pin exacto en apps/api/package.json), función interna `step()`
// de node_modules/.pnpm/@trpc+server@11.19.0_typescript@5.9.3/node_modules/
// @trpc/server/dist/tracked-*.mjs: por cada procedimiento hace
// `procedures[[...path, key].join(".")] = item` antes de devolver el árbol
// anidado por separado como `record`. Si una actualización de @trpc/server
// cambia esta forma, el control positivo de abajo lo va a gritar (mapa
// vacío o con otras claves), no un "pasa en silencio".
interface FlatProcedure {
  readonly _def: { readonly meta?: ProcedureMeta };
}

function flattenProcedures(
  appRouter: ReturnType<typeof createAppRouter>,
): Record<string, FlatProcedure> {
  return (appRouter._def as unknown as { procedures: Record<string, FlatProcedure> }).procedures;
}

// No hay un RN-XXX que citar: es la convención estructural de
// docs/api-conventions.md §9 ("un procedimiento sin meta.permission falla en
// el arranque, no en producción: un test recorre el router y verifica que
// todos lo declaran"), no una regla de negocio de perfumería — misma
// excepción que router.test.ts (WP-C01) ya usa para el esqueleto de
// transporte (docs/testing-strategy.md §2.2). Criterio de aceptación de
// WP-C05 (docs/backlog.md).
describe("docs/api-conventions.md §9 · todo procedimiento declara permission o permissionExempt", () => {
  it("ningún procedimiento del router montado queda sin declarar ninguno de los dos", () => {
    const procedures = flattenProcedures(createAppRouter(null));

    const undeclared = Object.entries(procedures)
      .filter(([, proc]) => !proc._def.meta?.permission && !proc._def.meta?.permissionExempt)
      .map(([path]) => path);

    expect(undeclared).toEqual([]);
  });

  // Control positivo: si `_def.procedures` alguna vez dejara de exponerse así
  // (por ejemplo, en una actualización de @trpc/server), el test de arriba
  // pasaría trivialmente sobre un mapa vacío sin recorrer nada — el mismo
  // riesgo que docs/backlog.md señaló para `pg_temp.expect_fail()` en
  // packages/db/tests/invariants.sql ("ningún error no prueba que un
  // invariante se cumple").
  it("de verdad recorrió los procedimientos montados hoy, incluidos inventario y compras", () => {
    const procedures = flattenProcedures(createAppRouter(null));

    expect(Object.keys(procedures).sort()).toEqual([
      "accounting.accounts.adjust",
      "accounting.accounts.archive",
      "accounting.accounts.byId",
      "accounting.accounts.create",
      "accounting.accounts.feeRates",
      "accounting.accounts.list",
      "accounting.accounts.movements",
      "accounting.accounts.options",
      "accounting.accounts.restore",
      "accounting.accounts.reverseMovement",
      "accounting.accounts.setFeeRate",
      "accounting.accounts.update",
      "accounting.cashbox.byId",
      "accounting.cashbox.close",
      "accounting.cashbox.current",
      "accounting.cashbox.list",
      "accounting.cashbox.open",
      "accounting.cashbox.recordMovement",
      "accounting.categories.create",
      "accounting.categories.deactivate",
      "accounting.categories.list",
      "accounting.categories.reactivate",
      "accounting.categories.rename",
      "accounting.entries.create",
      "accounting.supplierPayments.byOrder",
      "accounting.supplierPayments.create",
      "accounting.supplierPayments.reverse",
      "accounting.transfers.byId",
      "accounting.transfers.create",
      "accounting.transfers.reverse",
      "auth.mfa.confirmEnroll",
      "auth.mfa.enroll",
      "auth.mfa.verify",
      "auth.session.current",
      "auth.session.login",
      "auth.session.logout",
      "auth.session.refresh",
      "catalog.bom.create",
      "catalog.bom.list",
      "catalog.bom.remove",
      "catalog.bom.update",
      "catalog.category.create",
      "catalog.category.list",
      "catalog.category.update",
      "catalog.product.activate",
      "catalog.product.archive",
      "catalog.product.byId",
      "catalog.product.create",
      "catalog.product.list",
      "catalog.product.publish",
      "catalog.product.unpublish",
      "catalog.product.update",
      "catalog.tag.create",
      "catalog.tag.list",
      "catalog.tag.update",
      "catalog.variant.byId",
      "catalog.variant.create",
      "catalog.variant.list",
      "catalog.variant.setVisibility",
      "catalog.variant.update",
      "dashboard.inventory",
      "dashboard.margin",
      "dashboard.sales",
      "example.ping.effectCount",
      "example.ping.failWithBug",
      "example.ping.failWithCheckViolation",
      "example.ping.failWithUnmappedDbError",
      "example.ping.failWithUnmappedPrismaError",
      "example.ping.irreversibleEffect",
      "example.ping.list",
      "example.ping.requiresPermission",
      "inventory.adjustment.create",
      "inventory.decant.availability",
      "inventory.decant.cancel",
      "inventory.decant.execute",
      "inventory.decant.list",
      "inventory.decant.plan",
      "inventory.decant.start",
      "inventory.decant.undeliveredSales",
      "inventory.lot.create",
      "inventory.lot.history",
      "inventory.lot.open",
      "inventory.serial.create",
      "inventory.serial.history",
      "inventory.serial.list",
      "inventory.serial.release",
      "inventory.serial.returned",
      "inventory.stock.available",
      "market.purchaseOrder.approve",
      "market.purchaseOrder.byId",
      "market.purchaseOrder.create",
      "market.purchaseOrder.list",
      "market.purchaseOrder.remove",
      "market.purchaseOrder.transition",
      "market.receipt.byId",
      "market.receipt.cancel",
      "market.receipt.createDraft",
      "market.receipt.drafts",
      "market.receipt.list",
      "market.receipt.post",
      "market.receipt.receivableOrder",
      "market.sourcing.byId",
      "market.sourcing.convert",
      "market.sourcing.create",
      "market.sourcing.list",
      "market.sourcing.remove",
      "market.supplier.byId",
      "market.supplier.create",
      "market.supplier.list",
      "market.supplier.update",
      "sales.channel.list",
      "sales.customer.search",
      "sales.deposit.applyToOrder",
      "sales.deposit.byId",
      "sales.deposit.create",
      "sales.deposit.list",
      "sales.deposit.refund",
      "sales.deposit.unlink",
      "sales.order.byId",
      "sales.order.confirm",
      "sales.order.create",
      "sales.order.list",
      "sales.order.refund",
      "sales.order.remove",
      "sales.order.transition",
      "sales.serial.available",
      "settings.permission.list",
      "settings.role.create",
      "settings.role.list",
      "settings.role.remove",
      "settings.role.update",
      "settings.user.assignRole",
      "settings.user.create",
      "settings.user.list",
      "settings.user.removeRole",
      "settings.user.setActive",
    ]);
  });

  it("WP-C24 · leer usuarios y roles exige settings.user:read y todo cambio, settings.user:write", () => {
    const procedures = flattenProcedures(createAppRouter(null));
    const permissionOf = (path: string) => procedures[path]?._def.meta?.permission;

    expect(
      ["settings.user.list", "settings.role.list", "settings.permission.list"].map(permissionOf),
    ).toEqual(["settings.user:read", "settings.user:read", "settings.user:read"]);
    expect(
      [
        "settings.user.create",
        "settings.user.assignRole",
        "settings.user.removeRole",
        "settings.user.setActive",
        "settings.role.create",
        "settings.role.update",
        "settings.role.remove",
      ].map(permissionOf),
    ).toEqual(Array(7).fill("settings.user:write"));
  });

  // WP-C11: el permiso de la apertura de frasco es el que va a usar WP-B11
  // para la política de escritura de `inventory_lots` (docs/backlog.md,
  // fila de WP-B11: "apertura de frasco → el mismo permiso que use el
  // endpoint de WP-C11"). Si alguien lo cambia acá sin cambiar B11, la
  // política de la base y el endpoint dejan de coincidir.
  it("inventory.lot.open exige inventory.decant:execute (RN-LOT-02, mapeo de WP-B11)", () => {
    const procedures = flattenProcedures(createAppRouter(null));

    expect(procedures["inventory.lot.open"]?._def.meta?.permission).toBe(
      "inventory.decant:execute",
    );
  });

  // WP-C11b: el alta de un lote sellado por ajuste es un ajuste de inventario; la base ya la
  // admite con este permiso (`lots_insert` de 0030 y `movements_insert` de 0034).
  it("inventory.lot.create exige inventory.stock:adjust (caso borde 22, WP-C11b)", () => {
    const procedures = flattenProcedures(createAppRouter(null));

    expect(procedures["inventory.lot.create"]?._def.meta?.permission).toBe(
      "inventory.stock:adjust",
    );
  });

  // WP-C13: iniciar y ejecutar una orden de fraccionamiento exigen el permiso que la
  // política de escritura de `inventory_movements` (WP-B11d, docs/security-spec.md
  // §3.1) pide para los movimientos `decant_consumption`, `waste` y
  // `bom_consumption`; la cola solo lee. Si alguien cambia un permiso acá sin cambiar
  // la política, la ejecución deja de coincidir con la base y falla a mitad de la
  // transacción. `plan` exige `inventory.decant:plan` y solo ese (WP-C19, decisión de
  // José del 2026-10-07): el vendedor planifica sin `inventory.stock:read`.
  it("inventory.decant.* exige inventory.decant:plan para planificar, cancelar (WP-C13c) y ver la disponibilidad (WP-C13d), inventory.decant:execute para iniciar y ejecutar, e inventory.stock:read para la cola (RF-FRA-01…06)", () => {
    const procedures = flattenProcedures(createAppRouter(null));

    expect(procedures["inventory.decant.plan"]?._def.meta?.permission).toBe(
      "inventory.decant:plan",
    );
    expect(procedures["inventory.decant.availability"]?._def.meta?.permission).toBe(
      "inventory.decant:plan",
    );
    expect(procedures["inventory.decant.cancel"]?._def.meta?.permission).toBe(
      "inventory.decant:plan",
    );
    expect(procedures["inventory.decant.start"]?._def.meta?.permission).toBe(
      "inventory.decant:execute",
    );
    expect(procedures["inventory.decant.execute"]?._def.meta?.permission).toBe(
      "inventory.decant:execute",
    );
    expect(procedures["inventory.decant.list"]?._def.meta?.permission).toBe("inventory.stock:read");
    // WP-C13i: las ventas cobradas sin entrega las lee quien planifica y cancela (el vendedor no tiene stock:read).
    expect(procedures["inventory.decant.undeliveredSales"]?._def.meta?.permission).toBe(
      "inventory.decant:plan",
    );
  });

  // WP-C12: el alta suelta de una unidad es un ajuste; leer y trazar exigen
  // poder ver stock. El flujo real (cargar los seriales al recibir la
  // compra) tendrá el permiso de recepción, en WP-C15.
  it("inventory.serial.* exige inventory.stock:adjust para el alta y inventory.stock:read para consultar (RF-INV-10)", () => {
    const procedures = flattenProcedures(createAppRouter(null));

    expect(procedures["inventory.serial.create"]?._def.meta?.permission).toBe(
      "inventory.stock:adjust",
    );
    expect(procedures["inventory.serial.list"]?._def.meta?.permission).toBe("inventory.stock:read");
    expect(procedures["inventory.serial.history"]?._def.meta?.permission).toBe(
      "inventory.stock:read",
    );
  });

  // WP-C21d: la inspección de un reloj devuelto es un ajuste de inventario. Permiso provisional
  // (docs/decisiones/WP-C21d.md): dueño, encargado y depósito; el vendedor, 404.
  it("RN-SER-05 · inventory.serial.release exige inventory.stock:adjust", () => {
    const procedures = flattenProcedures(createAppRouter(null));

    expect(procedures["inventory.serial.release"]?._def.meta?.permission).toBe(
      "inventory.stock:adjust",
    );
  });

  // WP-E08b: la cola de inspección es de quien puede liberar (docs/decisiones/WP-E08b.md).
  it("RN-SER-05 · inventory.serial.returned exige el mismo permiso que liberar (inventory.stock:adjust)", () => {
    const procedures = flattenProcedures(createAppRouter(null));

    expect(procedures["inventory.serial.returned"]?._def.meta?.permission).toBe(
      "inventory.stock:adjust",
    );
  });

  // WP-C17: escribir un pedido (crear, borrar el borrador, pasarlo a espera de pago o
  // cancelarlo) es el permiso que la política de DELETE de `sale_orders` (0034) y el
  // mapeo de WP-B11 piden; leer, el de ver pedidos.
  it("RF-VTA-07, RF-VTA-08 · sales.deposit.* exige accounting.deposit:read/write; devolver exige sales.order:refund (y el servicio, deposit:write)", () => {
    const procedures = flattenProcedures(createAppRouter(null));
    for (const name of ["create", "applyToOrder", "unlink"]) {
      expect(procedures[`sales.deposit.${name}`]?._def.meta?.permission).toBe(
        "accounting.deposit:write",
      );
    }
    expect(procedures["sales.deposit.list"]?._def.meta?.permission).toBe("accounting.deposit:read");
    expect(procedures["sales.deposit.byId"]?._def.meta?.permission).toBe("accounting.deposit:read");
    expect(procedures["sales.deposit.refund"]?._def.meta?.permission).toBe("sales.order:refund");
  });

  // WP-T02 · RN-TES-08: las categorías de movimiento se leen con accounting.account:read (dueño y
  // encargado) y se administran con accounting.account:write (dueño), como dicen las políticas de 0058.
  it("RN-TES-08 · accounting.categories.list exige account:read y administrar exige account:write", () => {
    const procedures = flattenProcedures(createAppRouter(null));

    expect(procedures["accounting.categories.list"]?._def.meta?.permission).toBe(
      "accounting.account:read",
    );
    for (const name of ["create", "rename", "deactivate", "reactivate"]) {
      expect(procedures[`accounting.categories.${name}`]?._def.meta?.permission).toBe(
        "accounting.account:write",
      );
    }
  });

  it("WP-C17b · sales.channel.list exige sales.order:read: el channelId de sales.order.create sale de ahí", () => {
    const procedures = flattenProcedures(createAppRouter(null));
    expect(procedures["sales.channel.list"]?._def.meta?.permission).toBe("sales.order:read");
  });

  it("RF-VTA-01…03 · sales.order.* exige sales.order:write para escribir y sales.order:read para consultar", () => {
    const procedures = flattenProcedures(createAppRouter(null));

    expect(procedures["sales.order.create"]?._def.meta?.permission).toBe("sales.order:write");
    expect(procedures["sales.order.remove"]?._def.meta?.permission).toBe("sales.order:write");
    expect(procedures["sales.order.transition"]?._def.meta?.permission).toBe("sales.order:write");
    expect(procedures["sales.order.confirm"]?._def.meta?.permission).toBe("sales.order:write");
    // WP-C21: anular devuelve el inventario con `return_in`, cuyo permiso (0034, 0039) es el de reembolsar.
    expect(procedures["sales.order.refund"]?._def.meta?.permission).toBe("sales.order:refund");
    expect(procedures["sales.order.list"]?._def.meta?.permission).toBe("sales.order:read");
    expect(procedures["sales.order.byId"]?._def.meta?.permission).toBe("sales.order:read");
  });

  it("WP-E08c · sales.customer.search y sales.serial.available exigen sales.order:write: son de quien arma el pedido, no inventory.stock:read", () => {
    const procedures = flattenProcedures(createAppRouter(null));
    expect(procedures["sales.customer.search"]?._def.meta?.permission).toBe("sales.order:write");
    expect(procedures["sales.serial.available"]?._def.meta?.permission).toBe("sales.order:write");
  });

  it("RF-MKT-03 · aprobar requiere el permiso de aprobación, separado del permiso de escritura", () => {
    const procedures = flattenProcedures(createAppRouter(null));
    expect(procedures["market.purchaseOrder.approve"]?._def.meta?.permission).toBe(
      "market.purchase_order:approve",
    );
    expect(procedures["market.purchaseOrder.transition"]?._def.meta?.permission).toBe(
      "market.purchase_order:write",
    );
  });
});

// El test de arriba prueba que el crawl ESTÁTICO detecta la falta — esto
// prueba que, si igual llegara a producción sin pasar por ese test (por
// ejemplo, alguien lo corre con `--changed` y este archivo no cambió), el
// guard de tiempo de ejecución (`MISSING_PERMISSION_DECLARATION_ERROR`,
// trpc.ts) también corta. No es una mutación del código fuente (esto no
// tiene permiso de escritura sobre trpc.ts): es un router nuevo, ad hoc,
// armado con los mismos `router`/`staffProcedure` reales, con UN
// procedimiento deliberadamente sin `meta`.
describe("apps/api/src/trpc/trpc.ts · enforcePermissionGate — el guard de tiempo de ejecución, no solo el crawl estático", () => {
  it("invocar un procedimiento sin meta.permission ni meta.permissionExempt responde 500 INTERNAL, no pasa en silencio", async () => {
    const brokenRouter = router({
      broken: staffProcedure
        .output(z.object({ ok: z.literal(true) }).strict())
        .query(() => ({ ok: true as const })),
    });

    const app = Fastify();
    app.register(fastifyTRPCPlugin, {
      prefix: "/trpc",
      trpcOptions: { router: brokenRouter, createContext: buildCreateContext(null) },
    });

    const response = await app.inject({ method: "GET", url: "/trpc/broken?input=%7B%7D" });

    expect(response.statusCode).toBe(500);
    expect(response.json().error.data.appCode).toBe("INTERNAL");

    await app.close();
  });
});
