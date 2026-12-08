# WP-B11k — El depósito sin costos de lote ni del ledger

**Estado:** ☐ pendiente · **Bloque:** B · **Depende de:** B11g · [Índice](../backlog.md)

## Paquete

Separar `inventory.stock:read` del costo de lote: el depósito no lee costos por SQL

## Criterio de aceptación

Hallazgo de WP-B11g (2026-12-08), **a decidir por José**. Desde `0053` el depósito no lee los precios de una recepción contabilizada, pero sigue leyendo el costo de lo que entró por `inventory.stock:read`: `inventory_lots.unit_landed_cost_pyg`/`landed_cost_pyg`, `inventory_movements.total_cost_pyg` y `movement_cost_allocations` (con 0037 y `docs/security-spec.md` §2.1, por diseño: «Ver stock, lotes y costos de lote»). Su API no se los devuelve, pero un cliente SQL con la credencial de `joda_api` y su sesión sí. Opción ya escrita en security-spec §2.1: separar `inventory.stock:read` e `inventory.cost:read`; implica una proyección de lotes y del kardex sin costos para quien solo tiene el primero, y revisar los caminos que hoy leen lotes con ese permiso (abrir un frasco, ajustar, ejecutar un decant, contabilizar una recepción).
