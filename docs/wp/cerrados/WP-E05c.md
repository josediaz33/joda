# WP-E05c — Decidir con José si un reloj con requires_serial…

**Estado:** ☑ hecho · **Bloque:** E · **Depende de:** E05 · [Índice](../../backlog.md)

## Paquete

Decidir con José si un reloj con `requires_serial` implica `is_serialized = true` y política `serial`

## Criterio de aceptación

Resuelto el 2026-10-07: la variante de un reloj hereda `is_serialized` de `requires_serial` del producto, en el servicio de catálogo y sin marca aparte. `allocation_policy` no se tocó (DEFAULT `fifo`): pasó a WP-E05d, resuelto el 2026-11-01. Ver la resolución de E05c abajo

## Resolución (resumen)

**Resolución (E05c, 2026-10-07).** Las variantes de un reloj heredan `is_serialized` de `requires_serial` del producto: `createVariant` lo toma del producto (`resolveIsSerialized`, `apps/api/src/modules/catalog/service.ts`). La herencia vive en el servicio, no en la base. Un `isSerialized` que […]

_Texto completo (1 nota(s)): `git show 0eb6316:docs/backlog.md`, líneas 1112–1112._
