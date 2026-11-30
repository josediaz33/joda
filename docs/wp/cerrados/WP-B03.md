# WP-B03 — Suite de invariantes en el pipeline

**Estado:** ☑ hecho · **Bloque:** B · **Depende de:** B01 · [Índice](../../backlog.md)

## Paquete

Suite de invariantes en el pipeline

## Criterio de aceptación

`pnpm db:test` → 18/18 en verde en CI

## Resolución (resumen)

**Hallazgo de B03 — "no hubo error de SQL" no prueba que un invariante se cumple.** `pg_temp.expect_fail()` (en `tests/invariants.sql`) atrapa toda excepción y la registra en una tabla `results`, nunca relanza — un invariante roto que deja pasar una operación inválida no produce ningún error de […]

_Texto completo (1 nota(s)): `git show 0eb6316:docs/backlog.md`, líneas 143–143._

## Ver también

- La nota de [WP-B01](WP-B01.md) también menciona a este WP.
