# WP-M04 — Vitest falla con ERR_PACKAGE_IMPORT_NOT_DEFINED en Node…

**Estado:** ☑ hecho · **Bloque:** C · **Depende de:** — · [Índice](../../backlog.md)

## Paquete

Vitest falla con `ERR_PACKAGE_IMPORT_NOT_DEFINED` en Node 24

## Criterio de aceptación

`pnpm test` corre sin ese error en un entorno con Node 24.x — hoy `TypeError [ERR_PACKAGE_IMPORT_NOT_DEFINED]: Package import specifier "#module-evaluator" is not defined` rompe Vitest para todos los paquetes (`@joda/domain`, `@joda/contracts`, `@joda/config`, `@joda/db`, `@joda/api`), reproducible de forma idéntica sin relación con el contenido de ningún PR puntual. **Cerrado como no reproducible (2026-09-30):** ver la resolución debajo; reabrir si reaparece

## Resolución (resumen)

**WP-M04.** Encontrado en la revisión cruzada de WP-B08 (PR #50, 2026-09-22): un worktree aislado con Node 24.14.0 + Vitest 5.0.0 no pudo correr ningún test de Vitest, con `TypeError [ERR_PACKAGE_IMPORT_NOT_DEFINED]: Package import specifier "#module-evaluator" is not defined` — el archivo […]

**Resolución (M04, 2026-09-30): cerrado como no reproducible.** En el checkout principal, con Node 24.14.0 y Vitest 5.0.0, `vitest run` corre sin ese error en los cinco paquetes que el reporte nombra: `@joda/domain` (486 tests), `@joda/contracts` (120), `@joda/config` (18), `@joda/db` (395) y […]

**PRs:** #50

_Texto completo (2 nota(s)): `git show 0eb6316:docs/backlog.md`, líneas 692–694._
