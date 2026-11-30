# WP-B20 — Invariante en la base: una unidad serializada solo…

**Estado:** ☐ pendiente · **Bloque:** B · **Depende de:** C08d · [Índice](../backlog.md)

## Paquete

Invariante en la base: una unidad serializada solo existe en una variante con `is_serialized = true`

## Criterio de aceptación

Hallazgo de la revisión cruzada de #98. La guarda de C08d vive en el servicio y no cubre (a) a quien apaga sin permisos de inventario sobre los lotes (el bloqueo de `lockLotsOfVariant` corre con la visibilidad de quien llama: con roles a medida, WP-C24, no bloquearía nada), (b) un lote que nace después con sus unidades (la recepción, WP-C15) ni las del ETL, y (c) una carga directa a la base. Es un invariante, no lógica de negocio (ADR-026, que reemplazó a ADR-017), y va en la base: un trigger `SECURITY DEFINER` (como el de 0018) en `serialized_units` que toma `FOR SHARE` la fila de la variante y rechaza si `is_serialized` es falso, y otro en `product_variants` que rechaza apagarlo si hay unidades; con su prueba en `invariants.sql` (y la guarda anotada en `docs/data-model.md`) y una consulta de coherencia que encuentre variantes ya apagadas con unidades (para correr antes del corte, WP-F). El trigger sobre `product_variants` cierra además la lectura de `is_serialized` antes del bloqueo en `updateVariant`. Va **antes de WP-C24**. Migración nueva: carril DB
