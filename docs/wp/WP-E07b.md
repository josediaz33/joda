# WP-E07b — Cola de fraccionamiento: acción «Cancelar» y filtro por…

**Estado:** ☐ pendiente · **Bloque:** E · **Depende de:** E07, C13c · [Índice](../backlog.md)

## Paquete

Cola de fraccionamiento: acción «Cancelar» y filtro por estado

## Criterio de aceptación

Botón «Cancelar» por orden, con `<Can>` y confirmación, que llama a `inventory.decant.cancel` y relee la cola; selector de estado (`pending` / `in_progress`) con la entrada ya existente de `list`. Pruebas de interacción real de Dialog y Select; el humo cancela una orden.
