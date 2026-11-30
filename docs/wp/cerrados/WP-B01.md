# WP-B01 — Incorporar las 10 migraciones a packages/db/migrations/…

**Estado:** ☑ hecho · **Bloque:** B · **Depende de:** A01 · [Índice](../../backlog.md)

## Paquete

Incorporar las 10 migraciones a `packages/db/migrations/` y los scripts `db:*`

## Criterio de aceptación

`pnpm db:reset` desde cero sin errores

## Resolución (resumen)

**Resolución (B01/B02/B03, 2026-09-17, PR #29).** `packages/db` no tenía `package.json`: se lo agregó como workspace real (`@joda/db`), con el driver `pg` de Node en vez de `psql` — portable en Windows sin cliente de Postgres instalado y en CI. Los scripts de la raíz (`db:migrate`, `db:seed`, […]

**PRs:** #29

_Texto completo (1 nota(s)): `git show 0eb6316:docs/backlog.md`, líneas 130–130._
