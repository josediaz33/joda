# WP-C21b — Anular un pedido con decants (órdenes sin cancelar)

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C21, C13c · [Índice](../backlog.md)

## Paquete

Anular un pedido que tiene órdenes de fraccionamiento: pendientes, en curso o ya ejecutadas

## Criterio de aceptación

Hoy `sales.order.refund` responde 409 `CONFLICT_SALE_ORDER_HAS_DECANT_ORDERS` si el pedido tiene una orden de fraccionamiento sin cancelar (decisión provisional de C21): el líquido ya fraccionado no vuelve a granel y su costo lo escribe la ejecución (`decant_consumption`, `decant_yield`, `bom_consumption`, `waste`), no la venta. **Pregunta para José:** ¿qué se anula de un decant ya ejecutado (nada, el decant se pierde como costo, o vuelve como stock de decants)? **Criterio de aceptación (cuando José decida):** una orden `pending` o `in_progress` se cancela dentro de la anulación (C13c) soltando sus reservas; una `done` sigue la regla que José elija; el COGS del pedido y de sus líneas cierra contra las capas netas y `v_balance_drift` queda en cero; con prueba de pedido mixto como `joda_api`.
