# WP-C08p — catalog.product.update no debe dejar un producto sin…

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C08, C08g · [Índice](../backlog.md)

## Paquete

`catalog.product.update` no debe dejar un producto sin categoría primaria

## Criterio de aceptación

Hallazgo de la revisión cruzada de #99. `updateProduct` arma las asignaciones con `categoryAssignments(categoryIds, primaryCategoryId)`: con `categoryIds` y sin `primaryCategoryId`, todas quedan con `is_primary = false`, y el contrato solo exige `categoryIds` cuando viene `primaryCategoryId`, no al revés. El admin manda siempre las dos cosas, así que hoy lo alcanza un cliente externo; con `write` se le puede sacar la primaria a un producto ya publicado, y el caso borde 17 solo se verifica al publicar. El criterio: reenviar `categoryIds` sin `primaryCategoryId` se rechaza (o conserva la actual, a decidir) con un error en español, con su test; y qué pasa si el producto ya está publicado: rechazar el cambio, o aceptarlo y despublicar el producto, a decidir con José
