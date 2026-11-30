# WP-C13c — Cancelar una orden de fraccionamiento

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C13 · [Índice](../backlog.md)

## Paquete

Cancelar una orden de fraccionamiento (RN-EST-03)

## Criterio de aceptación

`inventory.decant.cancel`: cancelable desde `pending` e `in_progress`, no desde `done` (sus movimientos ya están en el ledger). Es la salida de una orden en curso que no se puede ejecutar (caso borde 2: el granel no alcanza). Cancelar una venta (C17/C19) cancela sus órdenes abiertas. **Suelta las reservas de la orden** con `releaseReservationsOf(tx, session, DECANT_WORK_ORDER_REFERENCE, id, deps)` (C18b; da 403 si quien cancela no puede liberarlas) **MVP: antes del corte.** Sin esta acción, E07 muestra órdenes en curso sin nada que hacer con ellas.
