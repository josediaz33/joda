# WP-C08q — Un producto archivado se puede reactivar, y vuelve sin…

**Estado:** ☑ hecho · **Bloque:** C · **Depende de:** C08e · [Índice](../../backlog.md)

## Paquete

Un producto archivado se puede reactivar, y vuelve sin publicar

## Criterio de aceptación

**Resuelto el 2026-10-12, decisión de José.** RN-CAT-04. `catalog.product.activate` también pasa un `archived` a `active` con `catalog.product:write` (sin `publish`) y deja `published_at` en nulo en la misma sentencia; publicarlo de nuevo exige `publish` (RN-CAT-03, y ahí un archivado se rechaza). La escritura es condicional (`status = 'archived'`) y toma la fila con `FOR UPDATE` para auditar el `published_at` que pisó. Interpretación del desarrollo: «reactivar» es volver a `active`, no a `draft`. Pruebas: con `write` pasa y queda sin publicar aunque tuviera `published_at` (bitácora con el antes y el después); uno que nunca se publicó; publicar de nuevo con solo `write` da 403 y con `publish` lo muestra la tienda; el lector, 403; carrera con otra reactivación y con el archivado (filas retenidas desde otra conexión). **Admin:** «Reactivar» para un archivado, con `write`, y se avisa que vuelve sin publicar (probado quitando el botón y quitando el `Can`)
