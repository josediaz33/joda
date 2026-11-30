# WP-M18 — Entorno local probable de punta a punta

**Estado:** ☑ hecho · **Bloque:** C · **Depende de:** C03, C04, C09, E04 · [Índice](../../backlog.md)

## Paquete

Entorno local probable de punta a punta: Auth local, setup, datos de muestra y humo e2e

## Criterio de aceptación

**Resuelto (2026-10-30, PR #114):** ver «Resolución (M18)». José sigue `docs/runbooks/entorno-local.md` y entra al admin local con cada rol.

## Resolución (resumen)

**Resolución (M18, 2026-10-30, PR #114).** `pnpm dev:setup` deja un entorno local de punta a punta (runbook: `docs/runbooks/entorno-local.md`):

- **Auth local, sin proveedor falso.** GoTrue `supabase/gotrue:v2.197.0` (versión fija) y un nginx 1.27 en el perfil `auth` de `infra/docker/docker-compose.yml`; `supabasePasswordProvider` corre sin cambios contra `/auth/v1`. `SUPABASE_ANON_KEY` es un JWT con rol `anon` firmado con el secreto de […]

**PRs:** #114

_Texto completo (2 nota(s)): `git show 0eb6316:docs/backlog.md`, líneas 667–677._

## Ver también

- La nota de [WP-C03b](../WP-C03b.md) también menciona a este WP.
