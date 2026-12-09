# WP-C25e — Índice en audit_log.request_id

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C25 · [Índice](../backlog.md)

## Paquete

WP-C25 deja el mismo `requestId` en cada línea de la bitácora y en `audit_log.request_id` (`text`), y cruza «por entidad» desde la bitácora hacia la auditoría. Hoy esa columna no tiene índice, así que buscar por `request_id` recorre toda la tabla (append-only y creciente).

## Criterio de aceptación

Una migración nueva (SQL a mano, siguiente número libre verificado en `origin/main`; la 0054 y la 0055 son de WP-C22 y WP-C24) crea `CREATE INDEX … ON app.audit_log (tenant_id, request_id) WHERE request_id IS NOT NULL`, con `tenant_id` primero por RLS; sin tocar los triggers de inmutabilidad. Se regenera `schema.prisma` con `pnpm db:pull` y pasan `pnpm db:reset && pnpm db:test`. Es nivel CRÍTICO (migración).
