# WP-B11g — El costo de lo vendido y los snapshots de costo no los…

**Estado:** ☐ pendiente (diseño decidido, sin implementar) · **Bloque:** B · **Depende de:** B11f · [Índice](../backlog.md)

## Paquete

El costo de lo vendido y los snapshots de costo no los lee el vendedor

## Criterio de aceptación

Hallazgo de WP-B11f (2026-10-07), **a decidir por José: es de diseño, no de esta capa**. B11f cerró el ledger, pero el mismo costo vive en columnas que RLS no esconde y que el vendedor lee: `sale_orders.cogs_pyg` y `sale_order_lines.cogs_pyg` (el costo de lo vendido, que C19 llena al confirmar) y los snapshots de `audit_log.after` (la apertura de un frasco y el alta de un lote sellado por ajuste, WP-C11b, guardan `unitLandedCostPyg`), `idempotency_keys.response` (la respuesta de un ajuste y la de `inventory.lot.create` incluyen costos) y, cuando H01 los use, `unposted_events.payload`. A sopesar: un DTO de la venta distinto por rol (RLS no filtra columnas), mover el COGS a una tabla con su propia política, y qué permiso lee la auditoría y las claves de idempotencia. Criterio: una prueba como `joda_api` con el vendedor que lea cada una de esas columnas y no obtenga un costo. **Ya NO va antes de WP-C19** (C19 se fusionó con el residual de abajo): C19 escribe `cogs_pyg` Y **`goods_receipt_lines` y `goods_receipts`** (precio unitario y flete prorrateado, que reconstruyen el costo de una recepción: 19000 × 7300 / 100 + 109500 = 1.496.500, el `total_cost_pyg` del movimiento 1 del smoke): **decidido por José (2026-10-08): no se cierran en este PR sino en la parte de DB de WP-C15**, con lectura `market.purchase_order:read` o `:receive` (el vendedor no tiene ninguno). El alcance de B11f es el ledger y sus capas de costo. **Compuerta explícita (revisión de #118, 2026-11-30): B11g tiene que estar cerrado ANTES de cualquier lectura o reporte de margen o de COGS (WP-C22 en adelante, cualquier panel de ventas o margen que lea COGS) y ANTES del corte de WP-F02.** WP-E08 se cerró sin leer COGS: su compuerta es que ninguna pantalla lo lea. Residual mientras tanto: `sale_orders.cogs_pyg` y `sale_order_lines.cogs_pyg` los lee el vendedor conectado como `joda_api` (RLS no filtra columnas); la API no los devuelve (el repositorio los omite y el DTO no los lleva) y nada los muestra, pero un cliente SQL con esa credencial los leería. No es implementable chico: elegir entre un DTO por rol y mover el COGS a una tabla con su política es una decisión de diseño de José

## Diseño decidido por José (2026-12-02) — requisito, no implementado

Sale la parte de «a decidir por José». Decisión: **el COGS sale de `sale_orders` y `sale_order_lines` a una tabla propia con su política RLS, y se lee con un permiso nuevo `sales.cogs:read`, que tienen solo `owner` y `manager`.** Alternativa descartada: un DTO de la venta distinto por rol (RLS no filtra columnas, así que un cliente SQL con la credencial del vendedor seguiría leyendo `cogs_pyg`). Cómo revertir: no aplica antes de implementar; después, expand/contract (volver a columnas) con su migración.

Lo que tiene que cumplir la implementación (otro PR, CRÍTICO: migración, RLS, permisos y dinero):

- Tabla nueva con `tenant_id`, RLS que exige `sales.cogs:read` y `audience = 'staff'`; `sale_orders.cogs_pyg` y `sale_order_lines.cogs_pyg` se retiran por expand/contract (nunca `DROP COLUMN` en el mismo deploy).
- Permiso `sales.cogs:read` en el catálogo, en `app.seed_roles` solo para `owner` y `manager`, y en el guion de corte de WP-F02 (verificar y volver a correr `seed_roles` por tenant).
- Prueba como `joda_api` con el vendedor: ninguna columna ni tabla legible le devuelve un costo (las de arriba, `audit_log.after`, `idempotency_keys.response`; `unposted_events.payload` cuando H01 lo use). Invariante nuevo en `packages/db/tests/invariants.sql`.
- Ajustar C19 (que escribe `cogs_pyg`) y RN-VTA-13 / `docs/security-spec.md` al cerrar.

**Recepciones de compra (hallazgo de la revisión de WP-C15, 2026-12-04).** `goods_receipts` y `goods_receipt_lines` ya no las lee el vendedor (`0050`), pero el costo de una recepción contabilizada (costo puesto, gastos prorrateados, flete y despacho) sigue legible por otras vías: `unposted_events.payload` (el evento `receipt.posted`, con `landed_cost_pyg`, `supplier_payable_pyg` y `freight_paid_pyg`), `audit_log.after` de `market.receipt.post` y `idempotency_keys.response` de esa mutación. La prueba como `joda_api` con el vendedor de arriba tiene que cubrirlas también.

**Requisito previo (compuerta) de:** cualquier lectura o reporte de margen o de COGS (WP-C22 en adelante, cualquier panel de ventas o margen que lea COGS, WP-E11) y WP-F02. Quedó anotado en cada uno. **Este WP sigue abierto (☐)**: lo decidido es el diseño, no la implementación.
