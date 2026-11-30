# WP-C19e — Venta: integridad de la línea del movimiento y…

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C19 · [Índice](../backlog.md)

## Paquete

Venta: integridad de la línea del movimiento y migración 0042 expand-safe

## Criterio de aceptación

Revisión de #118 (B5, B9). (1) Nada en la base ni en una prueba ata `sale_order_line_id` al pedido de `reference_id` (177 a 179 solo verifican tenant; la API lo garantiza por construcción): prueba del desajuste y, si hace falta, `UNIQUE (id, sale_order_id, tenant_id)` y FK de tres columnas (0039 lo dejó anotado). (2) 0042 §1 no es expand puro: recrea una FK más estricta y escanea `inventory_movements` bajo bloqueo fuerte; con datos migrados, `NOT VALID` + `VALIDATE CONSTRAINT`. Va antes de WP-F02.
