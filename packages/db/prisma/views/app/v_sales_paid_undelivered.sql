SELECT
  o.tenant_id,
  o.id AS sale_order_id,
  o.code AS sale_code,
  o.customer_id,
  o.confirmed_at,
  l.id AS sale_order_line_id,
  l.variant_id,
  v.sku,
  p.name AS product_name,
  l.qty,
  l.uom,
  l.line_total_pyg,
  (COALESCE(c.cancelled_orders, (0) :: bigint)) :: integer AS cancelled_orders,
  c.last_cancelled_work_order_id
FROM
  (
    (
      (
        (
          sale_orders o
          JOIN sale_order_lines l ON (
            (
              (l.sale_order_id = o.id)
              AND (l.tenant_id = o.tenant_id)
            )
          )
        )
        JOIN product_variants v ON (
          (
            (v.id = l.variant_id)
            AND (v.tenant_id = l.tenant_id)
            AND (
              v.production_mode = 'made_to_order' :: production_mode
            )
          )
        )
      )
      LEFT JOIN products p ON (
        (
          (p.id = v.product_id)
          AND (p.tenant_id = v.tenant_id)
        )
      )
    )
    LEFT JOIN LATERAL (
      SELECT
        count(*) AS cancelled_orders,
        (
          array_agg(
            w.id
            ORDER BY
              w.created_at DESC,
              w.id DESC
          )
        ) [1] AS last_cancelled_work_order_id
      FROM
        decant_work_orders w
      WHERE
        (
          (w.tenant_id = l.tenant_id)
          AND (w.sale_order_line_id = l.id)
          AND (w.status = 'cancelled' :: decant_wo_status)
        )
    ) c ON (TRUE)
  )
WHERE
  (
    (o.status = 'paid' :: sale_order_status)
    AND has_permission('inventory.decant:plan' :: text)
    AND (
      NOT (
        EXISTS (
          SELECT
            1
          FROM
            decant_work_orders w
          WHERE
            (
              (w.tenant_id = l.tenant_id)
              AND (w.sale_order_line_id = l.id)
              AND (w.status <> 'cancelled' :: decant_wo_status)
            )
        )
      )
    )
  );