-- =====================================================================
-- 0048_sales_paid_undelivered_view.sql  (WP-C13i; RN-EST-03, RN-FRA-01,
-- RN-FRA-03; decisión de José, 2026-12-02)
--
-- «COBRADAS SIN ENTREGA». Cancelar la orden de fraccionamiento de una
-- venta ya cobrada (`paid`) está permitido (con `inventory.decant:plan`,
-- el permiso que la creó): la venta queda `paid`, la línea de decant bajo
-- pedido queda sin orden activa y NADA avisa que falta fabricarla. Esta
-- vista lo muestra hasta que la línea se replanifique (otra orden, que el
-- índice único parcial de 0039 admite apenas la anterior está cancelada) o
-- la venta se anule (`sales.order.refund`).
--
-- QUÉ ES UNA FILA. Una línea de una venta `paid` cuya variante es un decant
-- bajo pedido (`production_mode = 'made_to_order'`, el mismo criterio con
-- que `sales.order.confirm` decide qué lleva orden) y que NO tiene una
-- orden `pending`, `in_progress` ni `done`. Una orden `done` es una línea
-- cumplida y no aparece. Si nunca tuvo orden (`cancelled_orders = 0`) también
-- aparece: es el mismo hueco visto desde otro lado (un dato heredado).
--   · Solo `paid`: es el único estado en que la línea se puede replanificar y
--     ejecutar (RN-FRA-01, RN-FRA-03), y hoy ningún camino de la API lleva el
--     pedido más allá. Una venta `awaiting_payment` no es «cobrada».
--
-- SEGURIDAD.
--   · `security_invoker = true` (invariante 63): las tablas de abajo se leen
--     con los permisos de quien consulta, y RLS corre como en una consulta
--     directa. La vista no suma acceso: filtra por tenant las mismas filas.
--   · Pide `inventory.decant:plan` DENTRO de la vista (`app.has_permission`
--     exige además una sesión de personal viva): sin él o sin contexto, cero
--     filas. No es solo por prolijidad: `decant_work_orders` solo la lee el
--     personal (0046); un contexto que no la ve (un cliente) vería TODAS las
--     líneas como «sin orden», es decir, el hueco que esta vista existe para
--     marcar, falso. La compuerta lo impide: falla cerrado.
--   · SIN COSTOS: ni `cogs_pyg` de la línea ni de la venta. Trae el precio de
--     venta (`line_total_pyg`), que ya ve quien lee la venta. Quien la lee sin
--     `inventory.stock:read` ni `accounting.*` no recibe nada de costo.
--   · Es una vista de `app.*`: el `ALTER DEFAULT PRIVILEGES` de 0010 le da
--     INSERT, UPDATE y DELETE a `joda_api`; se revocan (invariante 78).
--
-- Ningún dato que migrar. Solo agrega una vista: nada que expandir ni contraer.
-- =====================================================================
SET search_path = app, public;

CREATE VIEW app.v_sales_paid_undelivered
WITH (security_invoker = true) AS
SELECT
  o.tenant_id,
  o.id              AS sale_order_id,
  o.code            AS sale_code,
  o.customer_id,
  o.confirmed_at,
  l.id              AS sale_order_line_id,
  l.variant_id,
  v.sku,
  p.name            AS product_name,
  l.qty,
  l.uom,
  l.line_total_pyg,
  -- Qué pasó con la línea: cuántas órdenes se cancelaron y cuál fue la última.
  COALESCE(c.cancelled_orders, 0)::int AS cancelled_orders,
  c.last_cancelled_work_order_id
FROM app.sale_orders o
JOIN app.sale_order_lines l
  ON l.sale_order_id = o.id AND l.tenant_id = o.tenant_id
JOIN app.product_variants v
  ON v.id = l.variant_id AND v.tenant_id = l.tenant_id
 AND v.production_mode = 'made_to_order'
LEFT JOIN app.products p ON p.id = v.product_id AND p.tenant_id = v.tenant_id
LEFT JOIN LATERAL (
  SELECT count(*) AS cancelled_orders,
         (array_agg(w.id ORDER BY w.created_at DESC, w.id DESC))[1] AS last_cancelled_work_order_id
    FROM app.decant_work_orders w
   WHERE w.tenant_id = l.tenant_id
     AND w.sale_order_line_id = l.id
     AND w.status = 'cancelled'
) c ON true
WHERE o.status = 'paid'
  AND app.has_permission('inventory.decant:plan')
  AND NOT EXISTS (
    SELECT 1
      FROM app.decant_work_orders w
     WHERE w.tenant_id = l.tenant_id
       AND w.sale_order_line_id = l.id
       AND w.status <> 'cancelled'
  );

REVOKE INSERT, UPDATE, DELETE ON app.v_sales_paid_undelivered FROM joda_api;
