# WP-C21h — Política por comando en serialized_units

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C21d, B11 · [Índice](../backlog.md)

## Paquete

Que la base exija el permiso de cada escritura sobre `serialized_units`, como ya hace con `inventory_lots` y `inventory_movements`

## Criterio de aceptación

`serialized_units` conserva `tenant_access` (`FOR ALL`, `true`): cualquier staff del tenant escribe una unidad por SQL, y la inspección de WP-C21d (`inventory.stock:adjust`), la venta (`sales.order:write`) y la anulación (`sales.order:refund`) solo se exigen en la capa 2 de la API. **Criterio:** una política por comando (nunca `FOR ALL`): INSERT con `inventory.stock:adjust` o `market.purchase_order:receive`; UPDATE por lo que la fila es y queda siendo (`available → sold` con `sales.order:write`, `sold → returned` con `sales.order:refund`, `returned → destino` con el permiso de la inspección); DELETE para nadie. Con prueba como `joda_api` de cada rol sembrado y el invariante nuevo; sin romper la confirmación del vendedor, que no lee lotes.
