# WP-C19d — Confirmación: un solo lugar para el modo de bloqueo y…

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C19 · [Índice](../backlog.md)

## Paquete

Confirmación: un solo lugar para el modo de bloqueo y variantes releídas tras bloquear

## Criterio de aceptación

Revisión de #118 (B2, B4). (1) `list_sale_allocation_lots` fija `FOR UPDATE OF l` (0042): si `LOT_LOCK_MODE` pasa a `FOR NO KEY UPDATE`, el camino del vendedor no lo sigue (anotado en `stockLocks.ts` y RN-RES-07); pasar el modo a la función o una prueba que falle si divergen. (2) `findVariantsForConfirmation` lee política, `is_serialized`, `uom` y `production_mode` ANTES de `lockVariantsThenLots`: un `updateVariant` concurrente deja la decisión con la política vieja; releer tras bloquear. Criterio: prueba de concurrencia con `updateVariant` entre la lectura y el bloqueo.

## Decisiones y notas

**Baja pendiente (a) — pre-chequeo de `inventory.decant:plan` en `confirmOrder` (revisión de #118).** El pre-chequeo `has_permission('inventory.decant:plan')` en `confirmOrder` (`apps/api/src/modules/sales/service.ts`) evalúa `decantLines.length > 0` aunque los decants ya estén planificados por otro rol: un rol con solo `sales.order:write` recibe un 403 innecesario. Leer `alreadyPlanned` antes del pre-chequeo, o anotar la restricción en RN-VTA-07.

**Baja pendiente (b) — cita incorrecta en `docs/data-model.md:251` (revisión de #118).** La cita a RN-SER-04 es incorrecta: RN-SER-04 trata de la unidad frente a su lote, no frente al movimiento. Corregir la cita (o apuntar a la regla que sí habla del movimiento).
