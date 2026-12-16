# WP-C22b — Los cobros en efectivo y las señas entran solos a la caja

**Estado:** ☑ hecho · **Bloque:** C · **Depende de:** C22, C19 · [Índice](../../../backlog.md)

## Paquete

Hoy un cobro en efectivo (`payments` con método `cash`) y una seña en efectivo no mueven la caja: se cargan a mano como entrada (RN-CAJ-05, decisión provisional de C22). Engancharlos para que el servicio de cobros y el de señas escriban el `cash_movements` en la misma transacción, con `reference_type` y `reference_id`, y para que anular o devolver escriba la salida inversa.

## Criterio de aceptación

Cobrar en efectivo con la caja abierta registra la entrada en su moneda; sin caja abierta se define qué pasa (rechazo o cobro sin caja, a decidir con José). Idempotente y sin doble conteo con la entrada manual. Una devolución en efectivo es una salida. Pruebas de concurrencia contra el cierre de la caja.

**Para quien lo tome (hallazgos de C22):**

- **El vendedor no tiene `accounting.cashbox:write` ni `:read`** (dueño y encargado, security-spec §2.1). Si el cobro en efectivo lo registra un vendedor, el servicio de cobros escribe el movimiento de caja en nombre de otro permiso: hay que decidir cómo (la política de INSERT de `cash_movements` exige `cashbox:write` y `created_by` = el usuario de la sesión, y el guarda lo comprueba antes de leer), sin debilitar RLS. A decidir con José.
- **`accounting.cashbox.current` y `byId` no paginan:** devuelven la sesión con TODOS sus movimientos. Con cobros y señas entrando solos, una caja puede juntar cientos de filas por día: paginar los movimientos o resumirlos antes de enganchar los cobros.

**Absorbido por [WP-T04](WP-T04.md) (Bloque T, 2026-12-10):** no se toma por separado y se cierra junto con T04. Decisión de José para el punto abierto: sin caja abierta, **el cobro en efectivo se rechaza**. Las notas de arriba valen para T04.

## Resolución (resumen)

Cerrado junto con [WP-T04](WP-T04.md), que lo absorbió: el cobro en efectivo y la seña en efectivo entran solos a la caja en la misma transacción, con la caja cerrada se rechazan (decisión de José), la devolución en efectivo es una salida de la caja abierta y hay pruebas de concurrencia contra el cierre. El vendedor lo hace sin leer la caja (política angosta verificada en la base). El movimiento nace solo cuando llega `payment`: sin él no se mueve dinero (WP-T04d lo vuelve obligatorio). Pendiente que sigue abierto: paginar `accounting.cashbox.current` y `byId` ([WP-T04b](../WP-T04b.md)).

**PRs:** #171
