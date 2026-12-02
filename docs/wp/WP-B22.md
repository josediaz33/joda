# WP-B22 — Congelar las columnas de decant_work_orders que su UPDATE no debe tocar

**Estado:** ☐ pendiente · **Bloque:** B · **Depende de:** B18c · [Índice](../backlog.md)

## Paquete

Congelar por disparador las columnas de `decant_work_orders` que un UPDATE no debe cambiar

## Criterio de aceptación

Hallazgo de la revisión crítica de #131 (WP-B18c). La política de UPDATE de `decant_work_orders` (0046) decide por filas y por el estado resultante; una política no ve columnas. Hoy: (1) `inventory.decant:plan` puede, sobre una orden `pending` que cancela, cambiar `qty_units`, `executed_by`, `waste_actual` u otras columnas en el mismo UPDATE; (2) `inventory.decant:execute` puede cambiar `waste_actual` (o `executed_at`) de una orden `done` sin tocar `status`, porque `trg_decant_wo_status_guard` (0045) es `BEFORE UPDATE OF status` y no corre; eso mueve `v_decant_yield` (la merma real contra la esperada) sin dejar rastro. La API es la única barrera de columnas (ninguna ruta toca esas columnas fuera de su transición). **Criterio:** un disparador `BEFORE UPDATE` (invariante de integridad, no lógica de negocio; falla cerrado) que (a) congele todas las columnas de una orden `done` o `cancelled`; (b) en una orden `pending` deje cambiar solo `status` (a `in_progress` o `cancelled`), y en una `in_progress` solo `status`, `waste_actual`, `executed_by` y `executed_at` al pasar a `done`, con `tenant_id`, `source_lot_id`, `target_variant_id`, `sale_order_id`, `sale_order_line_id`, `qty_units`, `ml_per_unit`, `ml_expected`, `waste_expected`, `created_at` y `created_by` inmutables siempre; (c) un invariante por regla, probado como `joda_api` con el rol que hoy puede (vendedor y depósito) y rompiendo el disparador. Migración nueva (la 0046 no se edita una vez en `main`). Decidir con José si una orden `pending` admite reasignar el lote de origen (hoy ninguna ruta lo hace). Antes del corte (bloque F)
