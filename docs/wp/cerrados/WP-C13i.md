# WP-C13i — Venta cobrada cuya orden de fraccionamiento se cancela

**Estado:** ☑ hecho · **Bloque:** C · **Depende de:** C13c · [Índice](../../backlog.md)

## Paquete

Qué pasa con una venta cobrada (`paid`) cuando se cancela la orden de fraccionamiento de una de sus líneas

## Criterio de aceptación

Hallazgo de la revisión de #127 (M-2). `inventory.decant.cancel` no mira el estado de la venta (decisión restrictiva de WP-C13c: no se cambió el comportamiento): una venta `paid` cuya orden se cancela queda `paid` con la línea sin cumplir y sin orden activa. Se puede replanificar la línea (`inventory.decant.plan`) o anular la venta (`sales.order.refund`), pero nada avisa que falta. **(a)** Una vista o alerta de ventas cobradas con una línea de decant bajo pedido sin orden activa (sin orden no cancelada), para que el depósito o el dueño la vean. **(b) A decidir por José:** cancelar la orden de una venta `paid` ¿exige un permiso más fuerte (por ejemplo `sales.order:refund`), dispara la anulación de la venta, o dispara la replanificación? Verificable: una prueba de integración por la política elegida y otra de la vista o la alerta.

## Resolución (resumen)

**Resolución (C13i, 2026-12-02, `0048_sales_paid_undelivered_view.sql`; invariantes 239 a 242, `db:test` en 242/242; PR #137).** RN-EST-03, RN-FRA-03; regla en `docs/domain-rules.md` (RN-EST-03, «Qué cumple hoy el código»).

- **Decisión (b), CONFIRMADA por José (2026-12-02):** cancelar la orden de una venta `paid` está permitido, con el mismo permiso (`inventory.decant:plan`). No anula ni replanifica sola. Salió de `decisiones-provisionales.md` la fila de C13c. La API no cambia de comportamiento; la auditoría de la cancelación suma `saleOrderStatus` (el estado del pedido, leído con su fila tomada).
- **(a) Vista `app.v_sales_paid_undelivered`** (`security_invoker`): líneas de decant bajo pedido de una venta `paid` sin orden `pending`, `in_progress` ni `done`, con cuántas se cancelaron y la última. Pide `inventory.decant:plan` dentro de la vista y falla cerrado (sin contexto o con la audiencia `customer`, que no lee las órdenes, cero filas). Sin costos, importes, cliente ni fecha de cobro (revisión de #137, M-1: el `deposito` no tiene `sales.order:read`). Índice `decant_wo_by_line` para la cuenta de canceladas (EXPLAIN con 20 000 líneas cobradas: 94 ms, sin Seq Scan por línea). Escritura revocada a `joda_api` (invariante 78).
- **API:** `inventory.decant.undeliveredSales` (query, `inventory.decant:plan`, esquema `.strict()` del personal sin claves de costo), la más antigua primero.
- **Pruebas:** 4 invariantes y 8 mutaciones sobre la vista, todas detectadas (sin `paid`, permiso `sales.order:read`, sin `has_permission`, cancelada contada como activa, última por id, sin `made_to_order`, sin REVOKE, GRANT a `joda_readonly`/PUBLIC); el lector de control es el `deposito`. 10 de integración: cancelar `pending`/`in_progress` de una venta `paid`, la vista, replanificar y ejecutar la misma línea, `done` no se cancela, reembolso, venta sin cobrar, permisos y tenant, carrera cancelar contra ejecutar.
- **Fuera de alcance:** la pantalla «cobradas sin entrega» (E08); que avanzar una venta más allá de `paid` exija sus decants cumplidos (WP-C13l; hoy ningún camino de la API pasa de `paid`).
