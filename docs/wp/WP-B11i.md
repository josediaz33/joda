# WP-B11i — Contract: borrar cogs_pyg de la venta

**Estado:** ☐ pendiente · **Bloque:** B · **Depende de:** B11g · [Índice](../backlog.md)

## Paquete

Contract de WP-B11g: borrar `sale_orders.cogs_pyg` y `sale_order_lines.cogs_pyg`

## Criterio de aceptación

WP-B11g (`0053`) movió el COGS a `sale_cogs_entries` y dejó las dos columnas viejas fijas en cero por CHECK (`sale_orders_cogs_moved`, `sale_order_lines_cogs_moved`), sin borrarlas en el mismo despliegue (expand/contract). En un despliegue posterior a `0053`: una migración que las borre (y sus CHECK), `pnpm db:pull`, quitar el `omit` de `cogs_pyg` de `apps/api/src/modules/sales/repository.ts` y los invariantes 268 y 269 (que pasan a verificar que la columna no existe). Antes, comprobar que ningún código ni el ETL las lea o escriba (`grep cogs_pyg`).
