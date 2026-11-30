# WP-B09 — Auditar SET search_path en toda función de disparador…

**Estado:** ☑ hecho · **Bloque:** B · **Depende de:** C10 · [Índice](../../backlog.md)

## Paquete

Auditar `SET search_path` en toda función de disparador del esquema `app`

## Criterio de aceptación

Barrido de TODAS las funciones de `app.*` que se ejecutan desde triggers, verificando que declaren `SET search_path`. Riesgo alto: una función sin `search_path` propio falla solo cuando la ejecuta `joda_api`, no cuando la ejecuta el superusuario de una migración o de `packages/db/tests/` — el hallazgo de WP-C10 (`assert_movement_uom` y las otras cinco de `0009_invariants.sql`, corregidas ahí) pudo pasar desapercibido desde WP-B01 exactamente por eso. `assert_entry_balanced` (`0007_accounting.sql`) tiene el mismo defecto y no se tocó — deliberadamente fuera de WP-C10, que es un WP de inventario, no de contabilidad. No queda dentro de WP-C22: el defecto es transversal (afecta contabilidad, fiscal y cualquier disparador futuro), no específico de la contabilización. **Extendido por WP-B10:** (1) las funciones que imponen invariantes pasan a `SECURITY DEFINER` con `SET search_path` fijo — verifican integridad, no exponen datos: tienen que ver el lote sin importar los permisos de quien inserta (desde B10, `inventory_lots` exige `inventory.stock:read` también dentro del trigger, y un staff sin ese permiso no puede insertar un movimiento: prueba de comportamiento conocido en `rls_isolation.test.ts`, que este WP tiene que invertir); (2) invariante nuevo: el `tenant_id` de un movimiento coincide con el `tenant_id` de su lote — con `SECURITY DEFINER` el trigger ve lotes de cualquier tenant, y la FK `lot_id` no evalúa RLS (lección de B08): sin este invariante, un movimiento del tenant A podría referenciar un lote del tenant B y actualizar su saldo. **WP-C19 depende de este WP** (dependencia dura): el vendedor no tiene `inventory.stock:read` y es el primero que inserta movimientos. (3) **Todas las funciones que imponen invariantes se convierten JUNTAS, en el mismo PR, y todas fallan cerrado** (`IF NOT FOUND THEN RAISE`, `docs/data-model.md` §4.2): arreglar una por una puede destapar la siguiente. **Trampa concreta:** `assert_sealed_lot_not_open` lee `inventory_lots` y falla ABIERTO con la misma forma que tenía `guard_posted_journal` (`v_type = 'sealed' AND v_status = 'open_for_decant'` con NULL da falso). Hoy lo enmascara `trg_movement_uom`, que se ejecuta antes (orden alfabético de triggers) y falla cerrado. Si B09 pasa `assert_movement_uom` a `SECURITY DEFINER` y deja este igual, el vendedor va a poder vender como sellado un frasco abierto. `guard_posted_journal` ya quedó convertido en WP-B10 (`0017_guard_posted_journal_fail_closed.sql`): usarlo de modelo

## Resolución (resumen)

**Resolución (B09, 2026-09-25).** `packages/db/migrations/0018_invariant_triggers_security_definer.sql` convierte juntas las ocho funciones de disparador que quedaban. `guard_posted_journal` ya estaba convertida desde 0017.

- `assert_movement_uom`, `assert_sealed_lot_not_open`, `assert_cost_allocation_matches`, `assert_entry_balanced`, `init_lot_balance` y `project_lot_balance` pasan a `SECURITY DEFINER` con `search_path = app, pg_temp` y nombres calificados. Las que deciden sobre una fila fallan cerrado con `IF NOT […]

Invariantes 28–39 en `invariants.sql`, con un helper nuevo, `expect_fail_like`: el rechazo solo cuenta si viene con el mensaje esperado. Los 33 y 34 deshabilitan los demás triggers dentro del bloque para probar cada función por separado. El 34 es la trampa de este WP: `assert_sealed_lot_not_open` […]

En `rls_isolation.test.ts`, como `joda_api`:

- El test de "comportamiento conocido" que decía que el vendedor no puede insertar un movimiento ahora afirma lo contrario: el vendedor vende y el saldo baja.

Todo se verificó rojo antes y verde después: sin 0018 fallan 11 de los 12 invariantes nuevos (el 30 pasa igual contra un superusuario local) y 13 de los tests de comportamiento. **WP-C19 queda destrabado.**

**Revisión cruzada de B09 (2026-09-25, subagente `revisor`, sesión limpia).** Intentó cruzar tenants como `joda_api` real en cada trigger convertido: lote, variante, dos capas de costo, saldo, asiento y sombra en `pg_temp` sobre tres tablas. Además comparó el mensaje para un id inexistente con el […]

- **Bloqueante, corregido en la misma rama.** `assert_sealed_lot_not_open` decidía con el tipo de `NEW.variant_id`, que es un dato que pone quien inserta. Reproducido como vendedor: sobre un lote de tres frascos sellados con uno abierto, una venta que declaraba la variante de granel vendía uno de […]

_Texto completo (8 nota(s)): `git show 0eb6316:docs/backlog.md`, líneas 177–205._
