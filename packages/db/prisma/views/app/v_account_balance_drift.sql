SELECT
  a.id AS account_id,
  a.tenant_id,
  b.balance_minor,
  (
    COALESCE(
      sum(
        account_balance_delta(
          a.account_type,
          m.direction,
          (m.amount_minor) :: bigint
        )
      ),
      (0) :: numeric
    )
  ) :: bigint AS movements_minor
FROM
  (
    (
      financial_accounts a
      LEFT JOIN account_balances b ON ((b.account_id = a.id))
    )
    LEFT JOIN account_movements m ON ((m.account_id = a.id))
  )
GROUP BY
  a.id,
  a.tenant_id,
  b.balance_minor
HAVING
  (
    b.balance_minor IS DISTINCT
    FROM
      (
        COALESCE(
          sum(
            account_balance_delta(
              a.account_type,
              m.direction,
              (m.amount_minor) :: bigint
            )
          ),
          (0) :: numeric
        )
      ) :: bigint
  );