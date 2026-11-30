# WP-B11d — Permisos de escritura en las tablas hijas y en el ledger

**Estado:** ☑ hecho · **Bloque:** B · **Depende de:** B11 · [Índice](../../backlog.md)

## Paquete

Permisos de escritura en las tablas hijas y en el ledger

## Criterio de aceptación

**`inventory_movements`:** la política de INSERT mira `movement_type`. `sale` → `sales.order:write`; `adjustment` → `inventory.stock:adjust`; `decant_consumption`, `decant_yield`, `bom_consumption`, `waste` y los `transfer_in`/`transfer_out` → `inventory.decant:execute`; `purchase_receipt` → `market.purchase_order:receive`; `return_in` → `sales.order:refund`; **`return_out` → `market.purchase_order:write`** (es "devolución a proveedor", comentario del enum en `0001`: es compras y genera un crédito, no ventas). **Si algún tipo no encaja en el mapeo, se pregunta: no se asigna.** Los dos casos que estaban abiertos **los confirmó José (2026-10-01)**: `return_out` va con compras, y los `transfer_*` con `inventory.decant:execute`. Como los `transfer_*` no se distinguen por `movement_type` sino por `reference_type` (C11 los escribe con `lot_opening` y `lot_separation`, texto libre, `apps/api/src/modules/inventory/service.ts`), un `CHECK` impone que en un `transfer_*` el `reference_type` solo pueda ser `lot_separation` o `lot_opening`: si la política dependiera de un texto libre, alcanzaría con escribir otro. El día que exista otro tipo de transferencia, se agrega a propósito. **`purchase_order_lines`** con los permisos de `purchase_orders`; **`goods_receipts` y `goods_receipt_lines`** con `market.purchase_order:receive`. **`sale_orders`:** se borra solo en borrador, con su propia guarda de no volver a borrador según la matriz de A08, el mismo patrón que `trg_po_no_return_to_draft` (0031, ADR-026), con una diferencia: `SALE_ORDER_TRANSITIONS` (`packages/domain/src/sales/order.ts`) no tiene ninguna arista hacia `draft`, y `awaiting_payment` solo se alcanza desde `draft`, así que no hay un análogo de `pending_approval` que cubrir y la guarda es "entrar a `draft` solo desde `draft`". En la orden de compra, guardar solo `draft` dejaba el rodeo `sent → pending_approval → draft`: verificar la guarda de ventas con una prueba de varios pasos contra la matriz. Una venta se anula por reversión (RN-VTA-03), no se borra. Cada tabla trae su par de lectura (la trampa de B11) y el invariante 94 la cubre. Hoy, como vendedor, funcionaron un `UPDATE purchase_order_lines SET unit_price_minor = 1` y un `INSERT` de tipo `adjustment` de +5 sobre un lote, y borrar una venta desengancha la seña (`ON DELETE SET NULL`). **Va antes de WP-C13, WP-C15 y WP-C19.** Hallazgo de la revisión cruzada de B11 (2026-10-01); **decidido por José el 2026-10-01**. **Ampliado el 2026-10-02 (decisión de José, a partir de la revisión cruzada de este WP):** INSERT y DELETE de `purchase_order_lines` exigen que la orden padre esté en `draft` (EXISTS), y su SELECT exige `market.purchase_order:read`; `customer_deposits.sale_order_id` pasa de `ON DELETE SET NULL` a `RESTRICT`, y la API traduce el 23503; las políticas `pol_*` se renombran. Va con una fila nueva, WP-B11e, para `movement_cost_allocations`

## Resolución (resumen)

**Resolución (B11d, 2026-10-01; ampliada el 2026-10-02 con la revisión cruzada).** `0034_write_permissions_children_ledger.sql`. En cada tabla, la permisiva `tenant_access` `FOR ALL` con `true` (0014) pasa a una política por comando; el SELECT sigue por tenant salvo en `purchase_order_lines`. La […]

- **`inventory_movements`: INSERT según `movement_type`**, el mapeo de la fila con las dos decisiones de José del 2026-10-01 (confirmadas; la fila del backlog se corrigió el 2026-10-02): `return_out` (devolución a proveedor, es compras y genera un crédito) va con `market.purchase_order:write`, y los `transfer_in`/`transfer_out` con `inventory.decant:execute`. Los otros nueve: `sale` → `sales.order:write`; […]

_Texto completo (2 nota(s)): `git show 0eb6316:docs/backlog.md`, líneas 488–501._

## Ver también

- La nota de [WP-B11b](WP-B11b.md) también menciona a este WP.
