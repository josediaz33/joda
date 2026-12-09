# WP-B11k — El depósito sin costos de lote ni del ledger

**Estado:** ☐ pendiente · **Bloque:** B · **Depende de:** B11g · [Índice](../backlog.md)

## Paquete

Separar `inventory.stock:read` del costo de lote: el depósito no lee costos por SQL ni por la API

## Criterio de aceptación

Hallazgo de WP-B11g (2026-12-08, revisión de #150), **a decidir por José**. Desde `0053` el depósito no lee la fila de una recepción contabilizada, pero sigue leyendo el precio de lo que entró, por `inventory.stock:read` (0037 y `docs/security-spec.md` §2.1, por diseño: «Ver stock, lotes y costos de lote»). Con la credencial de `joda_api` y su sesión, un cliente SQL obtiene:

- **Columnas de costo del lote:** `inventory_lots.unit_cost_minor`, `currency`, `fx_rate_to_pyg`, `unit_landed_cost_pyg` y `landed_cost_pyg`. Cada lote nacido de una recepción lleva `goods_receipt_line_id`, que lo cruza con la línea (y la cantidad recibida): reconstruye el precio de compra que `0053` le esconde en `goods_receipt_lines`.
- **Ledger:** `inventory_movements.total_cost_pyg` (la entrada `purchase_receipt`, p. ej. 1.496.500 en el smoke, y cada salida).
- **Capas:** `movement_cost_allocations` (costo unitario y total por lote consumido). `cost_visibility.test.ts` cuenta las que lee el depósito: hoy mayor que cero, cero al cerrar este WP.
- **API:** la ejecución de un decant (`inventory.decant:execute`) le devuelve el `cogs` y `ExecuteDecantDialog` lo muestra.

Criterio: con el depósito sembrado, `cost_visibility.test.ts` (packages/db) da el barrido vacío, sin la lista `WAREHOUSE_KNOWN_LEAKS`, las pruebas del residual (lotes con costo, cruce con la recepción, `purchase_receipt` con costo y capas) dan cero, y una prueba de la API muestra que la ejecución de un decant no le devuelve el `cogs`. Opción ya escrita en security-spec §2.1: separar `inventory.stock:read` e `inventory.cost:read`; implica una proyección de lotes y del kardex sin costos para quien solo tiene el primero, y revisar los caminos que hoy leen lotes con ese permiso (abrir un frasco, ajustar, ejecutar un decant, contabilizar una recepción). Al cerrar, retirar la fila correspondiente de `docs/decisiones/WP-B11g.md`.

**A decidir por José:** si este WP es compuerta de WP-F02 (el corte a producción).
