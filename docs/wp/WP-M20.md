# WP-M20 — Separar las credenciales privilegiadas del entorno…

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** M18 · [Índice](../backlog.md)

## Paquete

Separar las credenciales privilegiadas del entorno local en otro archivo

## Criterio de aceptación

Hallado en la ronda 1 de la revisión de #114. `pnpm dev` carga el `.env.local` entero en el proceso de la API (`tsx watch --env-file-if-exists=../../.env.local`), así que `DATABASE_URL` (superusuario) y `SUPABASE_SERVICE_ROLE_KEY` quedan en su entorno aunque ningún código las lea; `assertRlsNotBypassed` aborta el arranque si la conexión eludiera RLS. Criterio: las credenciales privilegiadas (`DATABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `GOTRUE_*`) viven en `.env.setup.local` (ignorado por git), que leen solo el setup, el seed, `test:auth-local` y docker compose; `.env.local` conserva lo que necesitan la API, el admin y el humo; con una prueba de que el entorno de la API no las contiene y cuidando la migración de un `.env.local` ya creado.
