# WP-D07 — ETL: ventas históricas y saldo de caja

**Estado:** ☐ pendiente · **Bloque:** D · **Depende de:** D05 · [Índice](../backlog.md)

## Paquete

ETL: ventas históricas y saldo de caja

## Criterio de aceptación

Caja coincide con tolerancia cero

**Órdenes de fraccionamiento (WP-C13c, `0045`):** las órdenes de las ventas históricas se cargan con su línea y su pedido coherentes (la FK `(línea, pedido, tenant)` y el CHECK de `0045` aplican a los INSERT del ETL) y ya en su estado final: `done` y `cancelled` no cambian después (`trg_decant_wo_status_guard`). Una orden histórica `done` se carga junto con sus movimientos.
