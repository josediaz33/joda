# WP-E05b — Administración del árbol de categorías en el admin

**Estado:** ☑ hecho · **Bloque:** E · **Depende de:** E05 · [Índice](../../backlog.md)

## Paquete

Administración del árbol de categorías en el admin (RF-CAT-03)

## Criterio de aceptación

Alta, renombrado y reubicación de categorías, con orden entre hermanos y visibilidad (RF-CAT-03); el `path` materializado se mantiene al mover un nodo

## Resolución (resumen)

**Resolución (E05b, 2026-10-09).** Pantalla `/categorias` del admin (`routes/Categories.tsx`, enlace "Categorías" para quien tiene `catalog.product:read`; las acciones, para `catalog.product:write`, el mismo permiso de las demás mutaciones de categoría; desde WP-C08k, Mostrar/Ocultar pide además `catalog.product:publish`, RN-CAT-05). Árbol en profundidad con alta de raíz y de […]

_Texto completo (1 nota(s)): `git show 0eb6316:docs/backlog.md`, líneas 1123–1123._
