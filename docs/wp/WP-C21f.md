# WP-C21f — Dar de baja contable una unidad serializada dañada

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C21d · [Índice](../backlog.md)

## Paquete

Escribir la pérdida de una unidad serializada que la inspección marcó `damaged`: un ajuste negativo con su capa de costo

## Criterio de aceptación

WP-C21d deja la unidad en `damaged` y la saca del disponible, pero NO escribe ningún movimiento: el saldo del lote y su costo la siguen contando (decisión provisional, `docs/decisiones-provisionales.md`). **Criterio:** una acción de baja (o la propia liberación a `damaged`, si José lo decide) inserta un movimiento `adjustment` o `waste` de -1 unidad ligado a `serial_unit_id`, con su capa en `movement_cost_allocations` al costo del lote, el motivo y la auditoría; el saldo del lote baja, la unidad no se cuenta dos veces como retenida (`held`) y `v_balance_drift` queda en cero. **A decidir por José:** si la merma de un reloj devuelto y dañado es del negocio o del proveedor (devolución al proveedor, RMA `supplier_return`), y qué cuenta la recibe cuando exista el motor de posteo. **Requisito explícito (revisión de #138):** la baja NO puede contar la unidad dos veces. Como `held` descuenta del disponible las unidades `damaged` que están en el saldo del lote, dar de baja una unidad con un ajuste negativo dejaría `on_hand` 2, `held` 1 y `available` 1 (lo real es 2): la baja tiene que mover la unidad a un estado nuevo que `held` no cuente, o excluir de `held` las unidades dadas de baja. Hasta entonces, nadie ajusta a mano una unidad `damaged`. Verificable: prueba de integración como `joda_api` y un invariante de base.
