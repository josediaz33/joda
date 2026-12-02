# WP-B18b — Atar decant_work_orders.sale_order_line_id al…

**Estado:** ☑ hecho · **Bloque:** B · **Depende de:** B18 · [Índice](../../backlog.md)

## Paquete

Atar `decant_work_orders.sale_order_line_id` al `sale_order_id` de la misma orden

## Criterio de aceptación

Hallazgo B3 de la revisión cruzada de #112 (WP-B18). Las dos columnas son independientes en el esquema: puede haber una línea sin pedido o una línea de otro pedido. Hoy `plan` (C19) deriva el pedido de la línea, así que no pueden diferir por construcción; si aparece un segundo escritor de la columna (C13b, el ETL, una pantalla), la base lo tiene que impedir. **Criterio:** `UNIQUE (id, sale_order_id, tenant_id)` en `sale_order_lines`; FK compuesta `(sale_order_line_id, sale_order_id, tenant_id)` en `decant_work_orders` (una FK `MATCH SIMPLE` con una columna nula no verifica nada) y `CHECK (sale_order_line_id IS NULL OR sale_order_id IS NOT NULL)`; un invariante que lo rechace por nombre de constraint, probado rompiendo la migración. Migración nueva, sin editar `0039`. Va antes de habilitar a un segundo escritor, no antes de C19

## Resolución (resumen)

Resuelto por WP-C13c (PR #127, `0045_decant_order_integrity.sql`); verificado y cerrado en WP-B18c (PR #131), sin código. Cada punto del criterio contra `origin/main`: `UNIQUE (id, sale_order_id, tenant_id)` en `sale_order_lines` (`sale_order_lines_id_order_tenant_key`); FK compuesta `decant_wo_line_of_order_fkey (sale_order_line_id, sale_order_id, tenant_id)`, `ON DELETE RESTRICT`; `CHECK decant_wo_line_requires_order`; invariantes 217 y 218, que rechazan por nombre de constraint. «Probado rompiendo la migración»: en WP-B18c se quitaron la FK y el CHECK de la 0045 y los dos invariantes fallaron (217: «fue aceptado»). Se corrigieron dos párrafos de `docs/data-model.md` (4.9) y `docs/security-spec.md` que seguían diciendo que la base no lo imponía.
