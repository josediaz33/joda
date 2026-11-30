# WP-C19b — Ejecutar un decant completa el costo de su línea de…

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C19, C13 · [Índice](../backlog.md)

## Paquete

Ejecutar un decant completa el costo de su línea de venta y del pedido

## Criterio de aceptación

C19 deja la línea de un decant bajo pedido con `cogs_pyg` en cero (costo pendiente, RN-FRA-03). `inventory.decant.execute` suma el COGS de la ejecución (RN-FRA-04) a `sale_order_lines.cogs_pyg` de `decant_work_orders.sale_order_line_id` y a `sale_orders.cogs_pyg`, en la misma transacción, sin devolver el costo en la respuesta a quien no lo lee. Prueba: pedido mixto, ejecución, Σ de líneas = COGS del pedido = Σ de todas las capas, `v_balance_drift` en cero.
