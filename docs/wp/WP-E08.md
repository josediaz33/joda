# WP-E08 — Módulo ventas en el admin

**Estado:** ☐ pendiente · **Bloque:** E · **Depende de:** C17–C21, E04, B11g (para el COGS y el margen) · [Índice](../backlog.md)

## Paquete

Módulo ventas en el admin

## Criterio de aceptación

Venta de mostrador completa

**Compuerta de WP-B11g (2026-12-02):** ninguna pantalla ni procedimiento de este WP lee COGS ni margen hasta que B11g se implemente (tabla propia con RLS y `sales.cogs:read`, solo `owner` y `manager`).

**Pantalla «Cobradas sin entrega» (hallazgo de C13i, 2026-12-02):** lista de `inventory.decant.undeliveredSales` (`inventory.decant:plan`, sin costos): las ventas `paid` cuya línea de decant quedó sin orden activa tras cancelarla. Cada fila ofrece replanificar (`inventory.decant.plan`) o ir a reembolsar (`sales.order.refund`). Sin esta pantalla, la vista de la base (`app.v_sales_paid_undelivered`) existe pero nadie la mira.
