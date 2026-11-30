# WP-B09b — Revocar la escritura directa de joda_api sobre…

**Estado:** ☑ hecho · **Bloque:** B · **Depende de:** B09 · [Índice](../../backlog.md)

## Paquete

Revocar la escritura directa de `joda_api` sobre `inventory_balances`

## Criterio de aceptación

Hallazgo de la revisión cruzada de B09: `joda_api` tiene `INSERT`/`UPDATE`/`DELETE` sobre la proyección de saldos (GRANT general de `0010_security_rls.sql`), y el vendedor pudo sumar 999.999 al saldo de un lote sin tocar el ledger — contra el no negociable "nunca `UPDATE stock SET cantidad = ...`". Desde B09 la proyección la mantienen `init_lot_balance`/`project_lot_balance` como `SECURITY DEFINER`, así que `joda_api` ya no necesita escribirla. Criterio: migración con `REVOKE INSERT, UPDATE, DELETE ON app.inventory_balances FROM joda_api`; prueba como `joda_api` de que `UPDATE` directo falla con `42501` y de que un movimiento sigue proyectando el saldo; `v_balance_drift` en cero

## Resolución (resumen)

**Resolución (B09b, 2026-09-25).** `0024_revoke_balances_write.sql`: `REVOKE INSERT, UPDATE, DELETE ON app.inventory_balances FROM joda_api`. Conserva SELECT (C10, `v_stock_available`). La proyección la escriben solo `init_lot_balance` y `project_lot_balance`, SECURITY DEFINER desde B09.

Pruebas, rojo antes y verde después:

- **Invariante 74:** `joda_api` solo lee `inventory_balances` (`has_table_privilege`).

**Revisión cruzada de B09b, B14b y B15 (2026-09-29, subagente `revisor`, sesión limpia, worktree y Postgres propios).** Los tres aprobados, sin bloqueantes. Sobre la pila completa: 77/77 invariantes y 395/395 tests de `packages/db`.

- **B09b:** como `joda_api` real se rechazan UPDATE, INSERT, DELETE, TRUNCATE e `INSERT ... ON CONFLICT`. No hay otra vía: ninguna vista actualizable, ningún `INSTEAD OF`, y las dos SECURITY DEFINER son funciones de trigger. Un menor, anotado como **WP-B16**.

_Texto completo (5 nota(s)): `git show 0eb6316:docs/backlog.md`, líneas 382–389, 412–416._
