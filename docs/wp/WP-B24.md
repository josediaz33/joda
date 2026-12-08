# WP-B24 — Índice único parcial de lot_restoration

**Estado:** ☐ pendiente · **Bloque:** B · **Depende de:** C11b · [Índice](../backlog.md)

## Paquete

Defensa en profundidad de «no reponer dos veces el frasco de una apertura errónea»: hoy solo la sostiene la API (bloqueo del lote abierto y suma de los `adjustment` con `reference_type = 'lot_restoration'`).

## Criterio de aceptación

Migración nueva (CRÍTICO) con un índice único parcial simple sobre `inventory_movements (tenant_id, reference_id)` `WHERE reference_type = 'lot_restoration'`: un lote sellado abierto tiene siempre `qty_initial` = 1 (lo garantiza el trigger de 0028), así que admite un solo alta. Un invariante nuevo en `invariants.sql` (recalcular el conteo y el README) y una prueba de dos altas simultáneas que llegan a la base sin el bloqueo de la API.
