# WP-B20 — Invariante en la base: una unidad serializada solo…

**Estado:** ☑ hecho · **Bloque:** B · **Depende de:** C08d · [Índice](../../backlog.md)

## Paquete

Invariante en la base: una unidad serializada solo existe en una variante con `is_serialized = true`

## Criterio de aceptación

Hallazgo de la revisión cruzada de #98. La guarda de C08d vive en el servicio y no cubre (a) a quien apaga sin permisos de inventario sobre los lotes (el bloqueo de `lockLotsOfVariant` corre con la visibilidad de quien llama: con roles a medida, WP-C24, no bloquearía nada), (b) un lote que nace después con sus unidades (la recepción, WP-C15) ni las del ETL, y (c) una carga directa a la base. Es un invariante, no lógica de negocio (ADR-026, que reemplazó a ADR-017), y va en la base: un trigger `SECURITY DEFINER` (como el de 0018) en `serialized_units` que toma `FOR SHARE` la fila de la variante y rechaza si `is_serialized` es falso, y otro en `product_variants` que rechaza apagarlo si hay unidades; con su prueba en `invariants.sql` (y la guarda anotada en `docs/data-model.md`) y una consulta de coherencia que encuentre variantes ya apagadas con unidades (para correr antes del corte, WP-F). El trigger sobre `product_variants` cierra además la lectura de `is_serialized` antes del bloqueo en `updateVariant`. Va **antes de WP-C24**. Migración nueva: carril DB

## Resolución (resumen)

**Resolución (B20, 2026-12-02, `0047_serialized_unit_variant_flag.sql`).** La base impone RN-SER-02 con dos triggers `SECURITY DEFINER` (`search_path` fijo, `REVOKE ALL FROM PUBLIC`, fallan cerrado; solo invariante, ADR-026):

- `trg_serial_unit_variant_flag` (BEFORE INSERT OR UPDATE OF `variant_id`, `tenant_id` en `serialized_units`): lee la variante del tenant de la unidad con `FOR SHARE` y rechaza si no existe o `is_serialized` es falso. `trg_variant_serialized_unregistered` (BEFORE UPDATE OF `is_serialized` en `product_variants`, solo al apagarlo): rechaza si hay unidades de cualquier estado.
- `FOR SHARE` y no `KEY SHARE`: el `KEY SHARE` de la FK no choca con apagar el flag. Con dos conexiones (`serialized_unit_flag_locks.test.ts`) quien llega primero gana y el otro, ya confirmada la fila, es rechazado; no agrega interbloqueos al orden de RN-RES-07 (el orden invertido se interbloquea con o sin trigger, verificado).
- Invariantes 232 a 238 (`invariants.sql`, 238 en total) y 5 mutaciones detectadas. Falsos rechazos: solo las fixtures de pruebas que cargaban unidades en variantes sin serializar (ajustadas); ningún escritor de producción cambia (recepción C15 y ETL aún no existen y deben serializar la variante antes de su primera unidad).
- Coherencia previa al corte: `pnpm --filter @joda/db db:check:serials` (`packages/db/checks/`), anotada en WP-F02. La migración no aborta por datos viejos (decisión provisional, `docs/decisiones-provisionales.md`). Documentado en `docs/data-model.md` §4.17 y RN-SER-02.

**PRs:** #132
