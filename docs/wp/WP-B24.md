# WP-B24 — Índice único parcial de lot_restoration

**Estado:** ☐ pendiente · **Bloque:** B · **Depende de:** C11b · [Índice](../backlog.md)

## Paquete

Defensa en profundidad de «no reponer dos veces el frasco de una apertura errónea»: hoy solo la sostiene la API (bloqueo del lote abierto y suma de los `adjustment` con `reference_type = 'lot_restoration'`).

## Criterio de aceptación

Migración nueva (CRÍTICO) con un índice sobre `inventory_movements (tenant_id, reference_id)` donde `reference_type = 'lot_restoration'` que impida pasar de los frascos abiertos, o la forma equivalente que permita el modelo (un lote abierto de una unidad admite un solo alta; con `qty_initial` > 1 hace falta decidir cómo limitar por suma). Un invariante nuevo en `invariants.sql` (recalcular el conteo y el README) y una prueba de dos altas simultáneas que llegan a la base sin el bloqueo de la API.
