# WP-C13l — Avanzar una venta de `paid` con decants sin cumplir

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C13i · [Índice](../backlog.md)

## Paquete

Que una venta no pase de `paid` a `preparing`, `ready`, `shipped` o `delivered` mientras alguna línea de decant bajo pedido no tenga su orden cumplida

## Criterio de aceptación

**Nivel: CRÍTICO** (estado de la venta y bloqueos: el pedido se toma antes que las órdenes, RN-RES-07).

Hallazgo de C13i. La vista `app.v_sales_paid_undelivered` solo mira ventas `paid`, que es el estado donde la línea se puede replanificar y ejecutar (RN-FRA-01, RN-FRA-03). Hoy ningún camino de la API lleva el pedido más allá de `paid` (`sales.order.transition` solo hace `awaiting_payment` y `cancelled`). Cuando exista ese camino (WP-C20 o el que lo agregue): **(a)** rechazar con 409 el avance si una línea de decant bajo pedido no tiene una orden `done`; **(b)** decidir (José) si una orden `pending` o `in_progress` también lo impide o solo avisa; **(c)** una prueba de concurrencia contra cancelar la orden y contra ejecutarla a la vez. Si se opta por no rechazar, ampliar la vista a los estados posteriores a `paid` hasta que la línea esté cumplida.
