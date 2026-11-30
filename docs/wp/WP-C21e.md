# WP-C21e — Anulación: prueba determinista del orden de bloqueo

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C21 · [Índice](../backlog.md)

## Paquete

Prueba determinista de que la anulación toma variantes y lotes en orden ascendente, y notas de despliegue de `0043`

## Criterio de aceptación

La prueba de C21 prueba que la anulación toma el pedido antes que la variante y la variante antes que los lotes, y que dos anulaciones cruzadas no se interbloquean, pero esta última pasa por azar de llegada y no demuestra el orden ascendente **entre** variantes ni entre lotes. **Criterio:** con compuertas como las de `confirm.integration.test.ts` (una por variante y por lote, en los dos órdenes de llegada), la anulación de un pedido con tres variantes y lotes en orden contrario al de las líneas no se interbloquea y retiene cada bloqueo solo después de soltar el anterior de id menor. **Notas de despliegue de `0043`:** el índice único parcial y la FK compuesta sobre `inventory_movements` (el ledger, la tabla más grande) se crean sin `CREATE INDEX CONCURRENTLY` y toman un bloqueo de escritura mientras se construyen: con el ledger de producción, el guion de corte (WP-F02) tiene que crearlos antes de la carga masiva o con `CONCURRENTLY` fuera de la transacción de la migración.
