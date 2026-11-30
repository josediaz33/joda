# WP-C19h — Invariante de base: COGS del pedido = Σ de sus líneas

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C19b · [Índice](../backlog.md)

## Paquete

Invariante de base: COGS del pedido = Σ de sus líneas

## Criterio de aceptación

Hallazgo de la revisión de #124 (B-8). Hoy `sale_orders.cogs_pyg = Σ sale_order_lines.cogs_pyg` y «= Σ de las capas» lo garantizan la API y las pruebas, no la base. Migración nueva (número libre en `origin/main`, SQL a mano) con un invariante verificable en `packages/db/tests/invariants.sql` (más su prueba negativa, `EXPECTED_INVARIANT_COUNT` y `db:pull`): un pedido cuya suma de líneas no coincide con su `cogs_pyg` falla (disparador de invariante sobre `sale_orders`/`sale_order_lines`, sin lógica de negocio), y una vista o consulta de cuadre contra las capas de sus salidas `sale` y de las órdenes de sus líneas. Alcance aparte: el residual de WP-B11g crece, porque desde C19b los costos de decant también viven en `cogs_pyg` (legible por `joda_api`; el DTO de la venta los omite) hasta que B11g decida dónde vive el COGS.
