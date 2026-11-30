# WP-B02 — Seed: permisos, roles, plan de cuentas, reglas de posteo

**Estado:** ☑ hecho · **Bloque:** B · **Depende de:** B01 · [Índice](../../backlog.md)

## Paquete

Seed: permisos, roles, plan de cuentas, reglas de posteo

## Criterio de aceptación

`pnpm db:seed` idempotente; matriz de roles coincide con `security-spec.md`

## Resolución (resumen)

**Hallazgo de B02, de la revisión cruzada — `pnpm db:seed` solo no crea filas en `roles` para ningún tenant.** `seed/0001_seed_base.sql` carga el catálogo global de `permissions` y define `app.seed_chart_of_accounts(tenant)` / `app.seed_roles(tenant)` / `app.seed_posting_rules(tenant)`, pero no las […]

**Decisión de forma — `db:reset` borra esquemas, no la base.** `DROP SCHEMA app, public CASCADE` en vez de `DROP DATABASE` + `CREATE DATABASE`: no se puede borrar la base a la que uno mismo está conectado con esa misma conexión, y una credencial contra Postgres administrado (Supabase, RDS) rara vez tiene permiso para crear o borrar bases, pero sí para manejar sus propios esquemas — más portable sin perder nada, ya […]

**Verificación.** Al implementar, el sandbox de Windows no tenía Docker ni WSL2 disponibles (`docker version` → "Docker Desktop is unable to start"; `wsl -l` sin distribuciones) — se verificó en el job `db` de CI (PR #29, `postgres:16`), con el log confirmando `[db:test] invariants.sql OK — 18/18 […]

**PRs:** #29

_Texto completo (3 nota(s)): `git show 0eb6316:docs/backlog.md`, líneas 145–149._

## Ver también

- La nota de [WP-B01](WP-B01.md) también menciona a este WP.
