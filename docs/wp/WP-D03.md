# WP-D03 — ETL: catálogo, verticales, variantes, BOM

**Estado:** ☐ pendiente · **Bloque:** D · **Depende de:** D02 · [Índice](../backlog.md)

## Paquete

ETL: catálogo, verticales, variantes, BOM

## Criterio de aceptación

RF-MIG-02; conteos coinciden. Un producto no puede quedar con más de una variante de granel (índice único parcial de `0028`, invariante 84): si el v2 tiene más de una por producto, se reporta en la reconciliación (D08), no se acomoda en silencio **Criterio de WP-B11d (2026-10-02):** el CHECK `movement_transfer_reference_type` (`0034`) aplica también al ETL (`service_role` elude RLS, no los CHECK): las transferencias del v2 se mapean a `lot_separation` o `lot_opening`, o la carga falla. **`online_visible` solo en `sealed`, `decant` y `unit` (CHECK de `0038`, invariantes 132 a 136):** una variante `tester`, `supply` o `bulk` del v2 se carga con `online_visible = false`; la base rechaza lo contrario

**Nota de WP-B20 (`0047`):** el ETL carga las variantes con su `is_serialized` correcto **antes** de cualquier unidad (WP-D05): la base rechaza una unidad en una variante no serializada y apagar `is_serialized` con unidades. Lo ya cargado lo revisa `pnpm --filter @joda/db db:check:serials` (cero filas).
