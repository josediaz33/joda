# WP-C05 — Middleware de permisos con caché en Redis + regla de 404

**Estado:** ☑ hecho · **Bloque:** C · **Depende de:** C03 · [Índice](../../backlog.md)

## Paquete

Middleware de permisos con caché en Redis + regla de 404

## Criterio de aceptación

Test que recorre el router y falla si un procedimiento no declara permiso

## Resolución (resumen)

**Resolución (C05, 2026-09-21).** `requirePermission()` como middleware de tRPC (`enforcePermissionGate`, `apps/api/src/trpc/trpc.ts`), con caché de permisos en Redis (TTL 60 s) y la regla del 404, sobre la sesión de personal de WP-C03 y el gate de segundo factor de WP-C04.

- **`procedure` pasó a llamarse `staffProcedure`** (`trpc.ts`), alineado con el nombre que ya usaba `docs/api-conventions.md` §9 ("`staffProcedure` verifica audiencia y permiso en el middleware") — un rename mecánico, no un refactor nuevo: es exactamente lo que este WP construye.

Verificado con un test de integración nuevo (Testcontainers, `apps/api/src/modules/auth/permission.integration.test.ts`, 5 casos, contra `example.ping.requiresPermission`): sin cookie, `404`; con sesión pero sin ningún rol asignado, `404`, no `403`; con el permiso exacto (rol `vendedor` sembrado […]

**Revisión cruzada de C05 (2026-09-21).** No encontró violaciones de reglas no negociables ni de ADR-016 (verificó línea por línea: regla del 404 por defecto, permisos fuera del JWT, RLS intacta, catálogo de 28 permisos y matriz de §2.1 coincidiendo exacto con el seed). Encontró tres cosas antes de […]

- **Qué es un "módulo" para la excepción del 403 no estaba definido en ningún documento** — el código usa el prefijo antes de los `:` (`market.purchase_order`, no `market.*`), pero la matriz de §2.1 agrupa visualmente por `market.*` completo, así que un lector solo del documento podía inferir la […]

Un cuarto punto, no un hallazgo sino una verificación pendiente que el propio revisor señaló como fuera de su alcance (sin herramientas de escritura): que el guard de tiempo de ejecución (`MISSING_PERMISSION_DECLARATION_ERROR`, `trpc.ts`) realmente corta una petición, no solo que el test estático del router lo detecta antes de desplegar. Se agregó un test nuevo en `router.permissions.test.ts` que monta un router ad […]

Reverificado tras los cuatro cambios: `pnpm typecheck && pnpm lint && pnpm format:check` en verde; `@joda/api` 80/80 (79 + el caso nuevo del guard de runtime).

_Texto completo (7 nota(s)): `git show 0eb6316:docs/backlog.md`, líneas 745–765._
