# WP-B08c — FK que cruzan tablas con tenant_id sin verificar el…

**Estado:** ☑ hecho · **Bloque:** B · **Depende de:** B08b · [Índice](../../backlog.md)

## Paquete

FK que cruzan tablas con `tenant_id` sin verificar el tenant

## Criterio de aceptación

La nota de la revisión de B09 las había anotado en WP-B08b, pero B08b es la prueba de comportamiento de RLS, no esto. Una FK no evalúa RLS: hoy se puede crear una fila propia que apunte a una fila de OTRO tenant. Reproducido en la revisión de B09 con `inventory_lots.variant_id` y `parent_lot_id`. Mismo riesgo en `stock_reservations` (`variant_id`, `lot_id`, `serial_unit_id`), `serialized_units` (`variant_id`, `lot_id`) y `decant_work_orders` (`source_lot_id`, `target_variant_id`), y probablemente en otras tablas: el primer paso es el inventario completo. Desde B09, un movimiento sobre un lote con variante ajena ya se rechaza, pero el lote se puede crear igual. Corrección candidata: FK compuestas `(id, tenant_id)`, o triggers de invariante con el patrón de 0018. Criterio: inventario escrito de toda FK entre tablas con `tenant_id`, cada una cubierta, y una prueba como `joda_api` por FK que intente el cruce

## Resolución (resumen)

**Resolución (B08c, 2026-09-25).** `0023_cross_tenant_fks.sql`, ampliado según lo pedido por José: FKs con tenant, variante del movimiento igual a la del lote, y RN-LOT-03 extendida.

- **Inventario:** 103 FKs de una columna entre tablas con `tenant_id`, sacadas de `pg_constraint`. La lista literal vive en `cross_tenant_fks.test.ts`, que falla si aparece una nueva.

Pruebas, rojo antes y verde después:

- **Invariantes 67–73.** Sin 0023 fallan 6; el 72 es el control positivo del granel.

**Revisión cruzada de B08c (2026-09-29, subagente `revisor`, sesión limpia, worktree y Postgres propios; un primer intento se cortó por límite de uso).** Verificó como `joda_api` real y con evidencia:

- el ON DELETE se conserva en las 103 FKs, comparando `pg_constraint` antes y después de 0023, y `SET NULL (col)` deja intacto `tenant_id`;

Veredicto: aprobar con cambios.

- **Importante, corregido:** ADR-017 y RN-LOT-03 daban por decidido que el estado es terminal. Entonces pasaron a decir que estaba pendiente de confirmación de José. José lo confirmó el 2026-09-30 y RN-LOT-03 ya no lo marca (ADR-026).

**Preguntas abiertas para José, sin asumir:** `stock_reservations` y `serialized_units` tienen `variant_id` y `lot_id` a la vez, igual que los movimientos, y nada exige que coincidan. No se agregó porque no estaba pedido.

_Texto completo (9 nota(s)): `git show 0eb6316:docs/backlog.md`, líneas 339–380._
