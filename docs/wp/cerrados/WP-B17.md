# WP-B17 — CHECK en product_variants

**Estado:** ☑ hecho · **Bloque:** B · **Depende de:** E05 · [Índice](../../backlog.md)

## Paquete

CHECK en `product_variants`: `online_visible` solo en `sealed`, `decant` y `unit`

## Criterio de aceptación

Resuelto el 2026-10-09 en `0038_variant_online_visible_types.sql` (RN-CAT-02, invariantes 132 a 136). La normalización de `updateVariant` salió. Ver la resolución de B17 abajo

## Resolución (resumen)

**Resolución (B17, 2026-10-09).** `0038_variant_online_visible_types.sql`: `CHECK (NOT online_visible OR variant_type IN ('sealed', 'decant', 'unit'))`, llamado `product_variants_online_visible_type_check`. Es la regla de José, ahora escrita como RN-CAT-02 en `docs/domain-rules.md` (antes de […]

- **CHECK, no trigger.** Lee solo columnas de su propia fila; `AGENTS.md` y `database.md` reservan los triggers para invariantes, y un CHECK declarativo no falla abierto ni se deshabilita. Es una lista blanca: un valor nuevo de `variant_type` queda sin poder publicarse hasta que alguien lo agregue.

_Texto completo (2 nota(s)): `git show 0eb6316:docs/backlog.md`, líneas 524–531._
