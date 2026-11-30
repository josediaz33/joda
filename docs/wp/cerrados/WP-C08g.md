# WP-C08g — Publicación y despublicación del catálogo

**Estado:** ☑ hecho · **Bloque:** C · **Depende de:** C08, E05 · [Índice](../../backlog.md)

## Paquete

Publicación y despublicación del catálogo

## Criterio de aceptación

RF-CAT-09: publicar y despublicar modifican published_at de forma independiente del estado interno; solo procedimientos con catalog.product:publish pueden exponer un producto en las vistas públicas. El admin separa claramente Activo de Publicado y muestra el control solo a quien tiene ese permiso. Tests con un usuario que tiene catalog.product:write sin publish y con variantes no vendibles.

## Resolución (resumen)

**Resolución (C08g, 2026-10-12).** Tres procedimientos nuevos bajo `catalog.product:publish`, los únicos que tocan `published_at` y `online_visible`: `catalog.product.publish`, `catalog.product.unpublish` y `catalog.variant.setVisibility` (`{ id, onlineVisible }`). La regla está en […]

**PRs:** #99

_Texto completo (1 nota(s)): `git show 0eb6316:docs/backlog.md`, líneas 840–840._
