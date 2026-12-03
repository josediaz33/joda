# WP-E08 — Módulo ventas en el admin

**Estado:** ☐ pendiente · **Bloque:** E · **Depende de:** C17–C21, E04, B11g (para el COGS y el margen) · [Índice](../backlog.md)

## Paquete

Módulo ventas en el admin

## Criterio de aceptación

Venta de mostrador completa

**Compuerta de WP-B11g (2026-12-02):** ninguna pantalla ni procedimiento de este WP lee COGS ni margen hasta que B11g se implemente (tabla propia con RLS y `sales.cogs:read`, solo `owner` y `manager`).

**Pantalla «Cobradas sin entrega» (hallazgo de C13i, 2026-12-02):** lista de `inventory.decant.undeliveredSales` (`inventory.decant:plan`, sin costos): las ventas `paid` cuya línea de decant quedó sin orden activa tras cancelarla. Cada fila ofrece replanificar (`inventory.decant.plan`) o ir a reembolsar (`sales.order.refund`). La vista trae solo el código de la venta, la línea, la variante, la cantidad y las órdenes canceladas: la pantalla de ventas puede unir cliente, fecha de cobro e importes SI quien mira tiene `sales.order:read` (el `deposito` no lo tiene). `sales.order.refund` exige `sales.order:refund` y además, en el servicio, `inventory.stock:read`, `accounting.journal:read` y `accounting.deposit:read` (para leer lo que revierte): por seed solo `owner` y `manager` reúnen los cuatro. El depósito ve la fila y avisa, no reembolsa; la acción de reembolso debe ocultarse o deshabilitarse para quien no tenga los cuatro permisos. Sin esta pantalla, la vista de la base (`app.v_sales_paid_undelivered`) existe pero nadie la mira.
