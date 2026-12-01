# WP-C21b — Anular un pedido con decants (caso borde 13)

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C21, C13c · [Índice](../backlog.md)

## Paquete

Anular un pedido que tiene órdenes de fraccionamiento: implementar y validar el caso borde 13

## Criterio de aceptación

Hoy `sales.order.refund` responde 409 `CONFLICT_SALE_ORDER_HAS_DECANT_ORDERS` si el pedido tiene una orden de fraccionamiento no cancelada, pendiente, en curso o ejecutada (decisión provisional de C21). La regla ya está escrita: el **caso borde 13** de `docs/domain-rules.md` dice que el líquido fraccionado **no vuelve al granel** e ingresa **como lote propio de la variante decant en estado `quarantine`**. Lo que falta es implementarla y validarla, no decidirla: **(1)** una orden `pending` o `in_progress` se cancela dentro de la anulación, soltando sus reservas (C13c dejó `cancelLockedWorkOrders` y `cancelOpenWorkOrdersOfSale` en `decant/service.ts`, que reciben el pedido ya bloqueado y suman al bloqueo de variantes las que el llamador va a tomar); **(2)** una `done` ingresa los decants como un lote propio de la variante decant en `quarantine`, con el costo de lo ejecutado (capas de `decant_yield`), sin tocar el granel; **(3)** el COGS del pedido y de sus líneas cierra contra las capas netas y `v_balance_drift` queda en cero; **(4)** con prueba de pedido mixto como `joda_api`, y el orden de bloqueo de RN-RES-07 (el pedido, las variantes de la venta, del decant y de los insumos, y sus lotes). **Pregunta residual para José, solo si al implementar aparece:** qué hacer con la merma ya asentada (la del caso 13 no la menciona).
