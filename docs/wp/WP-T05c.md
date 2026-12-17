# WP-T05c — Cancelar una orden de compra con pagos

**Estado:** ☐ pendiente · **Bloque:** T · **Depende de:** T05 · **Nivel:** CRÍTICO · [Índice](../backlog.md)

## Paquete

WP-T05 no deja pagar una orden cancelada, pero **cancelar una orden que ya tiene pagos vigentes no se mira** (decisión provisional T05): la orden queda cancelada con lo pagado sin devolver y el dueño tiene que anular cada pago a mano. Hay que decidir y hacer lo que corresponde con un anticipo cuando la orden se cancela.

## Criterio de aceptación

- Cancelar una orden con pagos vigentes tiene un resultado definido: se rechaza hasta anular los pagos, o los anula en la misma transacción, o deja un saldo a favor con el proveedor (**decidir con José**). Lo que se haga sale por el ledger (inversos), nunca editando.
- La orden cancelada con pagos vigentes se ve en la pantalla de pagos de la orden y en el reporte.
- Concurrencia: un pago y la cancelación a la vez se serializan por la orden (el pago ya la toma `FOR UPDATE`); prueba roja.
- Si toca la cancelación de la orden (`market`), respetar el orden de bloqueo: sesión de caja, orden, cuenta.

## Preguntas abiertas

- ¿Anticipo no reembolsable, reembolso del proveedor (un ingreso manual) o crédito a favor?
