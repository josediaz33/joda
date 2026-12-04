# WP-D04 — ETL: proveedores, órdenes históricas

**Estado:** ☐ pendiente · **Bloque:** D · **Depende de:** D02 · [Índice](../backlog.md)

## Paquete

ETL: proveedores, órdenes históricas

## Criterio de aceptación

Conteos coinciden

**Nota de WP-C15 (2026-12-04):** una recepción histórica se carga como `draft`, luego sus líneas y recién entonces `posted` (con `fx_rate_to_pyg`): una recepción `posted` o `cancelled` es inmutable y no admite líneas nuevas (`0050`, `trg_receipt_*_draft_only`). Los precios y el costo puesto de las líneas se escriben antes de pasar a `posted`.
