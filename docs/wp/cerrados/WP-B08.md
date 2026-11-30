# WP-B08 — Barrido de RLS: toda tabla de app.* sin tenant_id/RLS,…

**Estado:** ☑ hecho · **Bloque:** B · **Depende de:** B06 · [Índice](../../backlog.md)

## Paquete

Barrido de RLS: toda tabla de `app.*` sin `tenant_id`/RLS, decidida y documentada, con prueba de regresión

## Criterio de aceptación

Cada tabla sin RLS tiene `tenant_id`+política, o una justificación escrita de por qué no la necesita; una prueba falla si aparece una tabla nueva sin ninguna de las dos

## Resolución (resumen)

**Resolución (B08, 2026-09-22, PR #50).** `packages/db/migrations/0014_rls_sweep.sql` — de las 25 tablas de `app.*` que dependían del tenant solo por FK transitiva (el mismo hueco que `product_media`, WP-C09), 23 recibieron `tenant_id` propio (retrocompletado desde el padre correspondiente vía […]

**Revisión cruzada de B08 (2026-09-22, subagente `revisor`, sesión sin contexto previo de la rama).** Las siete preguntas de `docs/runbooks/prompts-playbook.md` §4.2 más cinco puntos concretos, con verificación empírica contra Postgres real (no solo lectura) en los cuatro más delicados:

- **Backfill de `tenant_id`:** los 23 `JOIN` verificados uno por uno contra el DDL real de sus tablas padre, no contra lo que la migración dice hacer — todas las FK usadas son `NOT NULL REFERENCES`, así que una fila huérfana es estructuralmente imposible. Correcto.

**Corrección de un guarda mecánico, encontrada al aplicar la revisión, no parte de ella.** El comentario corregido de `0014_rls_sweep.sql` cayó en `scripts/hooks/block-migration-edit.mjs`: el hook bloqueaba tocar CUALQUIER migración ya commiteada, incluso en una rama sin fusionar todavía — más […]

Verificado: `pnpm db:reset && pnpm db:test` (22/22 invariantes + smoke sin deriva), `pnpm typecheck && pnpm lint && pnpm format:check` en verde, los cuatro checks de CI en verde antes de fusionar.

**PRs:** #50

_Texto completo (5 nota(s)): `git show 0eb6316:docs/backlog.md`, líneas 161–175._
