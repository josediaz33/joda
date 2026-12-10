# WP-C22d — Borrar `cash_movements` (contract de WP-T01)

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** T01 · [Índice](../backlog.md)

## Paquete

`0057_financial_accounts.sql` copió `cash_movements` a `account_movements` (mismo id) y la dejó congelada: ninguna ruta la lee ni la escribe. Falta la fase «contract»: una migración nueva que la borre, un deploy después.

## Criterio de aceptación

Se verifica antes que cada fila de `cash_movements` esté en `account_movements`; se borran la tabla, sus políticas, sus disparadores y `guard_retired_cash_movements`; se actualizan las pruebas que la nombran (`every_tenant_table.sql`, `rls_every_table`, `cross_tenant_fks`, invariante 321) y `schema.prisma`.
