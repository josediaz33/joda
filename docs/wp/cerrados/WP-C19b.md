# WP-C19b — Ejecutar un decant completa el costo de su línea de…

**Estado:** ☑ hecho · **Bloque:** C · **Depende de:** C19, C13 · [Índice](../../backlog.md)

## Paquete

Ejecutar un decant completa el costo de su línea de venta y del pedido

## Criterio de aceptación

C19 deja la línea de un decant bajo pedido con `cogs_pyg` en cero (costo pendiente, RN-FRA-03). `inventory.decant.execute` suma el COGS de la ejecución (RN-FRA-04) a `sale_order_lines.cogs_pyg` de `decant_work_orders.sale_order_line_id` y a `sale_orders.cogs_pyg`, en la misma transacción, sin devolver el costo en la respuesta a quien no lo lee. Prueba: pedido mixto, ejecución, Σ de líneas = COGS del pedido = Σ de todas las capas, `v_balance_drift` en cero.

## Resolución (resumen)

**Resolución (C19b, 2026-11-30; sin migración).** `inventory.decant.execute` suma el COGS de la ejecución (Σ de las capas que escribe, igual al del dominio: si difieren, falla) a `sale_order_lines.cogs_pyg` de `decant_work_orders.sale_order_line_id` y a `sale_orders.cogs_pyg`, en la misma transacción (RN-FRA-04, RN-COS-05).

- **Orden de bloqueo (RN-RES-07):** la ejecución toma primero el pedido de la línea (lo lee sin bloquear, luego `FOR UPDATE`), después la orden y después variantes y lotes: el mismo arranque que confirmar y planificar. Sin eso, ejecutar y confirmar el mismo pedido se interbloquean (mutación probada).
- **Se suma, no se pisa:** `updateOrderStatus` de la confirmación ahora hace `cogs_pyg = cogs_pyg + …`, para que un decant ejecutado antes del cobro no pierda su costo.
- **Sin costos hacia quien no los lee:** el vendedor no ejecuta (el router le da 403, tiene `decant:plan`; si llegara al servicio, 404 por la RLS de lotes, sin escribir nada ni nombrar montos); la respuesta de la ejecución no cambia; la auditoría suma solo `saleOrderId`/`saleOrderLineId`.
- **Decisiones provisionales** (`docs/decisiones-provisionales.md`): ejecutar con la venta sin cobrar es conducta de C13 y sigue igual (política y pedido trabado: WP-C19g); una orden sin línea ejecuta y su costo no llega a ninguna venta. Invariante de base: WP-C19h.
- **Pruebas:** pedido mixto (Σ líneas = pedido = Σ capas, `v_balance_drift` en cero), doble ejecución, reintento con `Idempotency-Key`, ejecutar antes de cobrar, rechazo del vendedor, orden sin línea, ejecución como depósito (rol real) y ejecutar/confirmar a la vez en los dos órdenes de llegada. Guarda defensiva: una orden con línea y sin pedido legible no se ejecuta.

**PRs:** #124
