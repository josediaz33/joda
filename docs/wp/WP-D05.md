# WP-D05 — ETL: movimientos de apertura por cada saldo existente

**Estado:** ☐ pendiente · **Bloque:** D · **Depende de:** D03 · [Índice](../backlog.md)

## Paquete

ETL: movimientos de apertura por cada saldo existente

## Criterio de aceptación

RF-MIG-04; sin historial inventado; stock coincide exacto. **Los invariantes de C11 y C12 aplican al ETL:** un lote sellado en `open_for_decant` tiene `qty_initial` = 1 (un lote de varios frascos con alguno abierto en el v2 no se carga tal cual, se carga separado como en RN-LOT-02, caso borde 21; invariantes 79–81), una unidad serializada es de la variante de su lote (invariante 86) y no hay más unidades registradas que `qty_initial` (RN-SER-03). Un dato del v2 que los viole se reporta en la reconciliación (D08), no se acomoda en silencio **Criterio de WP-B11d (2026-10-02):** el CHECK `movement_transfer_reference_type` (`0034`) aplica también al ETL (`service_role` elude RLS, no los CHECK): las transferencias del v2 se mapean a `lot_separation` o `lot_opening`, o la carga falla.
