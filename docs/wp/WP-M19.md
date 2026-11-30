# WP-M19 — Que pnpm db:* lea .env.local

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** M18 · [Índice](../backlog.md)

## Paquete

Que `pnpm db:*` lea `.env.local`

## Criterio de aceptación

Hallado en M18: los scripts de `packages/db` leen `DATABASE_URL` solo del entorno del proceso, así que `pnpm db:reset`/`db:test` a mano contra el Postgres del entorno local exigen copiar el valor de `.env.local` a la shell. Criterio: correrlos sin variables manuales (por ejemplo con `node --env-file-if-exists`), sin cambiar el comportamiento en CI.
