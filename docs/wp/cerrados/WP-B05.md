# WP-B05 — Testcontainers: base efímera por corrida de tests de…

**Estado:** ☑ hecho · **Bloque:** B · **Depende de:** B01 · [Índice](../../backlog.md)

## Paquete

Testcontainers: base efímera por corrida de tests de integración

## Criterio de aceptación

Un test de integración de ejemplo corre en CI en menos de 60 s

## Resolución (resumen)

**Resolución (B05, 2026-09-17, PR #31).** `packages/db/test/setup/db.ts` (`startTestDb`) levanta un `postgres:16` real vía `@testcontainers/postgresql`, corre `applyMigrations`/`applySeeds` de `scripts/lib/tasks.mjs` — las mismas funciones que usa `pnpm db:reset`, sin duplicar el runner — y […]

**Revisión cruzada de B05 (2026-09-17).** Encontró tres cosas antes de la corrida real de CI: `startTestDb()` no detenía el contenedor si `applyMigrations`/`applySeeds` fallaba a mitad de camino (podía dejarlo huérfano); el timeout de `60_000` del `beforeAll` del test de ejemplo podía leerse como […]

**PRs:** #31

_Texto completo (2 nota(s)): `git show 0eb6316:docs/backlog.md`, líneas 151–153._
