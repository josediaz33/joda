# WP-C08w — Pulido de WP-C08k: hallazgos no bloqueantes de la…

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C08k · [Índice](../backlog.md)

## Paquete

Pulido de WP-C08k: hallazgos no bloqueantes de la revisión de #104

## Criterio de aceptación

(1) **Alta sin `publish`:** una categoría creada por alguien con solo `write` nace visible (DEFAULT de la columna). Hoy no expone nada (no hay vista pública de categorías), pero con el storefront (G03) sí; decidir con José si el alta sin `publish` debe forzar «oculta». (2) **Auditoría:** mostrar u ocultar una categoría no deja entrada en la bitácora, a diferencia de `product.publish`, `product.unpublish` y `variant.setVisibility` (RN-CAT-03); si «es publicar», auditarlo con el antes y el después. (3) **Redacción de RN-CAT-05:** decir «`publish` además de `write`» (el procedimiento declara `write`: quien tiene `publish` sin `write` recibe 403 en el middleware) y agregar la prueba de ese caso. (4) **Orden del chequeo:** un pedido `{ parentId, isVisible }` rechazado toma igual el `lockCategoryTree` completo antes del 403; el chequeo solo necesita `existing.is_visible`. (5) El bullet «nunca escribe `is_visible`» de RN-CAT-05 es del desarrollo y no tiene «Procedencia» (parte de WP-C08t); la resolución de E05b dice «las acciones, para `write`», desactualizado para Mostrar/Ocultar. (6) La prueba de «403 sin cambios» no distingue si el 403 sale antes o después de mover: el rollback lo cubre, pero la frase «ocurre antes de mover o escribir» describe el orden y no lo garantiza una prueba

## Avance

**2026-12-08, [#PRNUM](https://github.com/josediaz33/joda/pull/PRNUM) (pulido liviano del catálogo).** Hechos: (3) RN-CAT-05 dice «`publish` además de `write`», con la prueba de quien tiene `publish` sin `write` (403 del middleware, la categoría no cambia); (5) la resolución de E05b menciona que Mostrar/Ocultar pide `publish` desde C08k, y la procedencia del bullet «nunca escribe `is_visible`» queda en WP-C08t. **Siguen abiertos:** (1) necesita una decisión de José; (2) cambia comportamiento (auditoría); (4) toca el orden respecto de `lockCategoryTree` (concurrencia, nivel CRÍTICO); (6) depende de (4).
