# WP-B15 — db:reset conserva el permiso de uso de public

**Estado:** ☑ hecho · **Bloque:** B · **Depende de:** B12 · [Índice](../../backlog.md)

## Paquete

`db:reset` conserva el permiso de uso de `public`

## Criterio de aceptación

Hallazgo aparte de la revisión de B12: el reset recreaba `public` sin el `USAGE` que trae una base nueva, y `joda_readonly` no podía leer `v_catalog_*` en local. Criterio: después de un reset, leer el catálogo local como `joda_readonly`

## Resolución (resumen)

**Hallazgo aparte, preexistente, corregido en WP-B15:** `pnpm db:reset` (`scripts/lib/tasks.mjs`, `resetSchema`) recrea `public` con `CREATE SCHEMA public` sin el `GRANT USAGE ... TO PUBLIC` que trae una base nueva. En la base local reseteada, `joda_readonly` no puede leer ningún `v_catalog_*` […]

**Resolución (B15, 2026-09-29).** Dos partes:

- `resetSchema` (`scripts/lib/tasks.mjs`) recrea `public` como una base nueva de PG15+: dueño `pg_database_owner` y `USAGE` para `PUBLIC`. La base local queda igual que CI, Testcontainers y producción.

Verificado como pidió José: después de `pnpm db:reset`, un login real como `joda_readonly` (por socket en el contenedor, no `SET ROLE`) lee `public.v_catalog_variants`. Sin la corrección: `permission denied for schema public`.

**Invariante 77:** `joda_readonly` y `joda_api` tienen `USAGE` sobre `public`. CI corre `db:reset` antes de `db:test`, así que también vigila el reset. Sin la corrección falla.

_Texto completo (5 nota(s)): `git show 0eb6316:docs/backlog.md`, líneas 287–287, 403–410._

## Ver también

- La nota de [WP-B09b](WP-B09b.md) también menciona a este WP.
