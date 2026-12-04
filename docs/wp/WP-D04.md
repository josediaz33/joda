# WP-D04 — ETL: proveedores, órdenes históricas

**Estado:** ☐ pendiente · **Bloque:** D · **Depende de:** D02 · [Índice](../backlog.md)

## Paquete

ETL: proveedores, órdenes históricas

## Criterio de aceptación

Conteos coinciden

**Nota de WP-C15 (2026-12-04):** una recepción histórica se carga como `draft`, luego sus líneas y recién entonces `posted` (con `fx_rate_to_pyg`): una recepción `posted` o `cancelled` es inmutable y no admite líneas nuevas (`0050`, `trg_receipt_*_draft_only`). Los precios y el costo puesto de las líneas se escriben antes de pasar a `posted`.

**Aviso (0050, WP-C15):** el ETL ya no puede corregir el precio ni la cantidad pedida de una línea de orden con la orden fuera de `draft` (`trg_po_line_terms_frozen`): las órdenes históricas se cargan con sus precios finales y en `draft`, y recién después se pasan a su estado, o la carga corre con un rol que elude el disparador (`session_replication_role = replica`, solo en la carga).
