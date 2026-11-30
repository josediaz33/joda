# WP-B16 — Revocar la escritura de joda_api sobre las vistas de…

**Estado:** ☑ hecho · **Bloque:** B · **Depende de:** B09b · [Índice](../../backlog.md)

## Paquete

Revocar la escritura de `joda_api` sobre las vistas de `app.*`

## Criterio de aceptación

Hallazgo menor de la revisión cruzada de B09b: el `ALTER DEFAULT PRIVILEGES ... ON TABLES` de 0010 también alcanza a las vistas, y `joda_api` tiene INSERT, UPDATE y DELETE sobre `v_balance_drift`, `v_decant_yield`, `v_stock_available` y `v_trial_balance`. Hoy es inocuo: ninguna es actualizable ni tiene `INSTEAD OF`. Pero una vista futura simple sobre `inventory_balances` heredaría la escritura y reabriría B09b. Criterio: REVOKE sobre las vistas existentes, un default que no las alcance, e invariante que falle si `joda_api` tiene escritura sobre alguna vista. **Cerrado con el default sin acotar:** Postgres no lo permite, lo sustituye el invariante 78 (ver Resolución)

## Resolución (resumen)

**Resolución (B16, 2026-09-29).** `0027_revoke_views_write.sql` revoca INSERT, UPDATE y DELETE de `joda_api` sobre `v_balance_drift`, `v_decant_yield`, `v_stock_available` y `v_trial_balance`. Conservan SELECT. De los tres puntos del criterio se cumplen dos; el tercero no se puede: **no existe un […]

Probado rompiéndolo, cada vez tras un `db:reset`: INSERT directo sobre una vista; UPDATE solo por columna (`has_table_privilege` no lo ve, `has_any_column_privilege` sí); DELETE; una vista nueva simple sobre `inventory_balances` que hereda el default de 0010; y un UPDATE concedido a `PUBLIC`. Las […]

**Con las cuatro vistas actuales nada era explotable, y no hay forma de demostrar una diferencia:** como `joda_api` real, escribir en ellas da `cannot update view ... not automatically updatable` antes de llegar al chequeo de permisos. Lo que sí se demostró es el caso que B16 previene. Una vista […]

Otras vías para acotar el default —bajarlo a solo SELECT y conceder la escritura tabla por tabla, o un event trigger que revoque al crearse una vista— cambian el modelo de 0010 o suman un trigger que no impone un dato (ADR-017); no se evaluaron a fondo ni se tomaron en este WP. **Vistas […]

_Texto completo (4 nota(s)): `git show 0eb6316:docs/backlog.md`, líneas 418–424._
