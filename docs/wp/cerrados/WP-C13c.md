# WP-C13c — Cancelar una orden de fraccionamiento

**Estado:** ☑ hecho · **Bloque:** C · **Depende de:** C13 · [Índice](../../backlog.md)

## Paquete

Cancelar una orden de fraccionamiento (RN-EST-03)

## Criterio de aceptación

`inventory.decant.cancel`: cancelable desde `pending` e `in_progress`, no desde `done` (sus movimientos ya están en el ledger). Es la salida de una orden en curso que no se puede ejecutar (caso borde 2: el granel no alcanza). Cancelar una venta (C17/C19) cancela sus órdenes abiertas. **Suelta las reservas de la orden** con `releaseReservationsOf(tx, session, DECANT_WORK_ORDER_REFERENCE, id, deps)` (C18b; da 403 si quien cancela no puede liberarlas) **MVP: antes del corte.** Sin esta acción, E07 muestra órdenes en curso sin nada que hacer con ellas.

**Nota de la revisión de #124 (B-5):** nada en la base ata `decant_work_orders.sale_order_line_id` al `sale_order_id` de la orden (la FK compuesta solo verifica tenant); WP-C19b suma el costo al pedido de la LÍNEA, y la API garantiza por construcción que ambos coinciden. Al tocar las órdenes aquí, agregar esa garantía (FK `(sale_order_line_id, sale_order_id)` contra `sale_order_lines` o un invariante) o dejarla anotada como no necesaria. Además, esta cancelación no alcanza a una orden `done`: el pedido trabado se decide en WP-C19g.

## Resolución (resumen)

**Resolución (C13c, 2026-11-30, `0045_decant_order_integrity.sql`; invariantes 217 a 221, `db:test` en 221/221; PR #127).** RN-EST-03, RN-FRA-03; reglas en `docs/domain-rules.md` (RN-EST-03, «Qué cumple hoy el código»).

- **`inventory.decant.cancel`** (`inventory.decant:plan`, motivo obligatorio, `Idempotency-Key`): `pending` e `in_progress` pasan a `cancelled` y sueltan TODO lo que reservaron (`releaseReservationsOf`); sin movimientos ni saldos tocados. `done` y ya cancelada: 409. Orden de bloqueo: pedido, orden, variantes (sin lotes); contra `execute` gana uno y el otro recibe 409 (probado a la vez).
- **Cancelar una venta cancela sus órdenes abiertas** (`transitionOrder`), en un solo bloqueo ascendente con las reservas del propio pedido; una `done` traba el pedido (409, WP-C19g) y sin `inventory.decant:plan` es 403.
- **B-5 (#124):** la FK pasa a `(línea, pedido, tenant)` y un CHECK impide línea sin pedido; `trg_decant_wo_status_guard`: `done` y `cancelled` terminales, y una orden con movimientos no se cancela (409 `CONFLICT_DECANT_ORDER_HAS_MOVEMENTS`). Se corrigió el invariante 147 (cancelaba la `done` del smoke).
- **B-9 (C19b):** prueba de la guarda de M-1 con una política RESTRICTIVE que oculta `sale_order_lines`: ejecutar y cancelar dan error y no cambian nada. **B-10:** la nota de arriba es criterio de aceptación.
- **Decisiones provisionales** (permiso, motivo, consumo parcial, cascada, FK): `docs/decisiones-provisionales.md`. Cinco mutaciones sobre las guardas nuevas, las cinco detectadas.
- **Fuera de alcance:** anular una venta con órdenes (C21b), destrabar el pedido con una `done` (C19g), el humo e2e (E07e) y la acción de la cola (E07b).
