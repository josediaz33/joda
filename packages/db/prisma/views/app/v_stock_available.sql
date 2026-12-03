SELECT
  b.tenant_id,
  b.variant_id,
  sum((b.on_hand) :: numeric) AS on_hand,
  COALESCE(r.reserved, (0) :: numeric) AS reserved,
  (
    (
      sum((b.on_hand) :: numeric) - COALESCE(r.reserved, (0) :: numeric)
    ) - COALESCE(h.held, (0) :: numeric)
  ) AS available,
  COALESCE(h.held, (0) :: numeric) AS held
FROM
  (
    (
      inventory_balances b
      LEFT JOIN LATERAL (
        SELECT
          sum((sr.qty) :: numeric) AS reserved
        FROM
          stock_reservations sr
        WHERE
          (
            (sr.variant_id = b.variant_id)
            AND (sr.released_at IS NULL)
            AND (sr.expires_at > NOW())
          )
      ) r ON (TRUE)
    )
    LEFT JOIN LATERAL (
      SELECT
        (count(*)) :: numeric AS held
      FROM
        serialized_units u
      WHERE
        (
          (u.variant_id = b.variant_id)
          AND (u.tenant_id = b.tenant_id)
          AND (u.lot_id IS NOT NULL)
          AND (
            u.status = ANY (
              ARRAY ['returned'::serial_status, 'quarantine'::serial_status, 'damaged'::serial_status, 'refurbished'::serial_status]
            )
          )
        )
    ) h ON (TRUE)
  )
GROUP BY
  b.tenant_id,
  b.variant_id,
  r.reserved,
  h.held;