# WP-C22b — Los cobros en efectivo y las señas entran solos a la caja

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C22, C19 · [Índice](../backlog.md)

## Paquete

Hoy un cobro en efectivo (`payments` con método `cash`) y una seña en efectivo no mueven la caja: se cargan a mano como entrada (RN-CAJ-05, decisión provisional de C22). Engancharlos para que el servicio de cobros y el de señas escriban el `cash_movements` en la misma transacción, con `reference_type` y `reference_id`, y para que anular o devolver escriba la salida inversa.

## Criterio de aceptación

Cobrar en efectivo con la caja abierta registra la entrada en su moneda; sin caja abierta se define qué pasa (rechazo o cobro sin caja, a decidir con José). Idempotente y sin doble conteo con la entrada manual. Una devolución en efectivo es una salida. Pruebas de concurrencia contra el cierre de la caja.
