# WP-B11j — El COGS de la venta cuadra con sus capas de costo

**Estado:** ☐ pendiente · **Bloque:** B · **Depende de:** B11g · [Índice](../backlog.md)

## Paquete

La base comprueba que el COGS de una línea coincide con sus capas de costo

## Criterio de aceptación

Hallazgo de WP-B11g (2026-12-08). `sale_cogs_entries` (`0053`) se escribe sin leer (el vendedor al confirmar, el depósito al ejecutar un decant), y la base solo verifica el permiso por origen, el signo y que la línea sea de su pedido: quien tiene `sales.order:write` puede agregar una fila `confirm` con cualquier monto sobre cualquier línea del tenant. No es un hueco nuevo (antes podía reescribir `cogs_pyg` de la venta con un `UPDATE`), pero el COGS alimenta el margen y el asiento. A decidir: un invariante diferido (al COMMIT, el COGS de cada línea tocada = Σ de las capas de sus salidas `sale`, `return_in` y de sus decants, sin las de `lot_depletion`) o atar cada fila a un movimiento de esa transacción, como `app.can_allocate_cost_to_movement` (0039). Revisar el caso de las filas `backfill`.
