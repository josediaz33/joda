# WP-B08b — Pruebas de comportamiento de RLS por tabla, no solo de…

**Estado:** ☑ hecho · **Bloque:** B · **Depende de:** B08 · [Índice](../../backlog.md)

## Paquete

Pruebas de comportamiento de RLS por tabla, no solo de que `relrowsecurity` esté activo

## Criterio de aceptación

Prueba parametrizada que recorra todas las tablas con `tenant_id` y verifique los tres casos de `rls_isolation.test.ts` (sin tenant → 0 filas, otro tenant → 0 filas, tenant real → filas de verdad), conectada como `joda_api` — incluye ejercitar los TRIGGERS de esas tablas como `joda_api` (un `INSERT`/`UPDATE` real que los dispare), no solo las políticas de RLS: es el mismo hueco que dejó pasar desapercibido el hallazgo de WP-B09 desde WP-B01

## Resolución (resumen)

**Resolución (B08b, 2026-09-25).** `packages/db/test/integration/rls_every_table.test.ts`, conectado como `joda_api` real. Cubre las **61 tablas con `tenant_id`** con tres casos cada una:

- sin tenant → cero filas;

**Fixture nuevo, `packages/db/test/fixtures/every_tenant_table.sql`.** El smoke dejaba 28 tablas sin filas del tenant real, y ahí "otro tenant ve cero" no prueba nada. El fixture pone una fila en cada una, más el tenant vecino y una sesión viva por owner (WP-B13).

**Listas literales, con prueba de completitud:**

- La lista de tablas se compara contra `pg_class`: una tabla nueva con `tenant_id` hace fallar el test hasta que se la agregue.

**Triggers ejercitados como `joda_api`:**

- `set_updated_at` en sus 12 tablas.

**Alcance, aclarado en la revisión cruzada.** La nota de la revisión de B09 había mandado a WP-B08b las FK que cruzan tenants (`stock_reservations`, `serialized_units`, `decant_work_orders`, `inventory_lots.variant_id`/`parent_lot_id`). B08b no las resuelve: prueba el comportamiento de las […]

**Probado rompiéndolo.** Una migración temporal quitó `tenant_isolation` de `tags` y dejó en `brands` una `tenant_isolation` RESTRICTIVE con `USING (true)`, un caso que el invariante 23 no detecta. Fallaron exactamente los 4 casos esperados, y la migración temporal se borró. 203 pruebas en ~10 s.

_Texto completo (9 nota(s)): `git show 0eb6316:docs/backlog.md`, líneas 294–316._
