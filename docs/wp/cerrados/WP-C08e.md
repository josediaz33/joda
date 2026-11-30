# WP-C08e — Camino para activar un producto

**Estado:** ☑ hecho · **Bloque:** C · **Depende de:** C08, C05 · [Índice](../../backlog.md)

## Paquete

Camino para activar un producto (`draft` → `active`)

## Criterio de aceptación

Con `catalog.product:write` solo si `published_at` es nulo. Si ya fue publicado alguna vez, exige `catalog.product:publish`. (Con C08g, despublicar deja `published_at` en nulo: «publicado alguna vez» se lee como «`published_at` no nulo»; el historial queda en `audit_log`.) Hoy E05 no tiene forma de activar un producto

## Resolución (resumen)

**Resolución (C08e, 2026-10-12).** `catalog.product.activate` (`{ id }`) pasa un borrador a activo; el permiso mínimo es `catalog.product:write` y, si el producto tiene `published_at`, el servicio exige además `catalog.product:publish` (403 `FORBIDDEN_INSUFFICIENT_PERMISSION`): el router le pasa […]

_Texto completo (1 nota(s)): `git show 0eb6316:docs/backlog.md`, líneas 842–842._
