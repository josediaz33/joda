# WP-B06 — Prueba de aislamiento RLS con el rol joda_api

**Estado:** ☑ hecho · **Bloque:** B · **Depende de:** B01, B05 · [Índice](../../backlog.md)

## Paquete

Prueba de aislamiento RLS con el rol `joda_api`

## Criterio de aceptación

Sin tenant → 0 filas; otro tenant → 0 filas; `UPDATE` al libro → denegado

## Resolución (resumen)

**Resolución (B06, 2026-09-18, PR #33).** `packages/db/test/integration/rls_isolation.test.ts` levanta Postgres vía `startTestDb()` (WP-B05), corre `tests/smoke_business_flow.sql` (ya expuesto como `runSmokeBusinessFlow()`, `scripts/lib/smoke.mjs`) para dejar datos reales del tenant `11111111-…` y […]

**PRs:** #33

_Texto completo (1 nota(s)): `git show 0eb6316:docs/backlog.md`, líneas 159–159._
