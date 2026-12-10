import { uuidGenerator } from "../adapters/uuidGenerator.js";
import { createAccountingRouter } from "../modules/cashbox/router.js";
import { createCatalogRouter } from "../modules/catalog/router.js";
import { createDashboardRouter } from "../modules/dashboard/router.js";
import { createMarketRouter } from "../modules/market/router.js";
import { createSalesRouter } from "../modules/sales/router.js";
import { createAuthRouter } from "../modules/auth/router.js";
import type { AuthServiceDeps } from "../modules/auth/service.js";
import { createInventoryRouter } from "../modules/inventory/router.js";
import { createSettingsRouter } from "../modules/settings/router.js";
import { createExampleRouter } from "./exampleRouter.js";
import { router } from "./trpc.js";

// Los módulos de negocio (catálogo, inventario, ventas, ...) se agregan acá
// con el WP de cada uno (docs/backlog.md, bloque C). `auth` (WP-C03) es el
// primero: es una función, no un objeto estático, porque createAuthRouter
// necesita el Postgres/Redis/StaffAuthProvider reales de apps/api/src/index.ts
// (AppRouter, el TYPE, sí se puede derivar sin invocar la función con
// argumentos reales — ver `ReturnType` abajo). `example` (WP-C06) también
// pasó a ser factory: su procedimiento `irreversibleEffect` necesita el
// mismo `db` que `authDeps`, no uno propio.
export function createAppRouter(authDeps: AuthServiceDeps | null) {
  return router({
    example: createExampleRouter(authDeps?.db ?? null),
    auth: createAuthRouter(authDeps),
    // Publicar estampa `published_at` con el reloj de `authDeps` (real en producción,
    // fijo en los tests): el servicio no llama a `new Date()` (WP-C08g).
    catalog: createCatalogRouter(authDeps?.db ?? null, authDeps ? { clock: authDeps.clock } : null),
    // El reloj es el mismo de `authDeps` (real en producción, fijo en los
    // tests); los ids de los lotes que nacen en una apertura los genera
    // `uuidGenerator` (WP-C11).
    inventory: createInventoryRouter(
      authDeps?.db ?? null,
      authDeps ? { clock: authDeps.clock, idGenerator: uuidGenerator } : null,
    ),
    // La recepción estampa fechas con el reloj de `authDeps` y los ids de lotes y unidades salen
    // de `uuidGenerator` (WP-C15).
    market: createMarketRouter(
      authDeps?.db ?? null,
      authDeps ? { clock: authDeps.clock, idGenerator: uuidGenerator } : null,
    ),
    // Pedidos de mostrador (WP-C17): el reloj es el de `authDeps`, así `placed_at`, la
    // fecha de cada transición y el año del código salen del mismo reloj que los demás módulos.
    sales: createSalesRouter(authDeps?.db ?? null, authDeps ? { clock: authDeps.clock } : null),
    // Caja y arqueo (WP-C22): mismo reloj que los demás módulos. Sin asientos: eso es de WP-H01.
    accounting: createAccountingRouter(
      authDeps?.db ?? null,
      authDeps ? { clock: authDeps.clock } : null,
    ),
    // Inicio del admin (WP-E15): solo lecturas; el reloj decide qué día es «hoy» en Asunción.
    dashboard: createDashboardRouter(
      authDeps?.db ?? null,
      authDeps ? { clock: authDeps.clock } : null,
    ),
    // Usuarios y roles (WP-C24): Redis para invalidar el caché de permisos y de sesión al cambiar
    // roles o desactivar a alguien; el reloj estampa la revocación de sus sesiones.
    settings: createSettingsRouter(
      authDeps?.db ?? null,
      authDeps ? { redis: authDeps.redis, clock: authDeps.clock } : null,
    ),
  });
}

export type AppRouter = ReturnType<typeof createAppRouter>;
