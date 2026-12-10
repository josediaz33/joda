# WP-D07 — ETL: ventas históricas y saldo de caja

**Estado:** ☐ pendiente · **Bloque:** D · **Depende de:** D05 · [Índice](../backlog.md)

## Paquete

ETL: ventas históricas y saldo de caja

## Criterio de aceptación

Caja coincide con tolerancia cero

**Órdenes de fraccionamiento (WP-C13c, `0045`):** las órdenes de las ventas históricas se cargan con su línea y su pedido coherentes (la FK `(línea, pedido, tenant)` y el CHECK de `0045` aplican a los INSERT del ETL) y ya en su estado final: `done` y `cancelled` no cambian después (`trg_decant_wo_status_guard`). Una orden histórica `done` se carga junto con sus movimientos.

**Cuentas y movimientos del v2 (WP-T01, `0057`).** `Account` va a `financial_accounts` (`digital_wallet` pasa a `wallet`; en guaraníes salvo que el dato diga otra cosa; con su cuenta contable por defecto) y `Movement` a `account_movements`, con `date` como `occurred_at`; las categorías y las transferencias dependen de T02 y T03. El efectivo del v2 va a la cuenta de caja en guaraníes, que solo se mueve con una sesión: se carga con una sesión de apertura. La base no admite saldos negativos ni intermedios: si el historial del v2 pasa por negativo, se carga el saldo a la fecha de corte como `opening_balance` o se decide relajar la guarda. No cargar con `session_replication_role = replica` sin comprobar después `app.v_account_balance_drift` (cero filas) y que cada saldo coincida con el v2, tolerancia cero.
