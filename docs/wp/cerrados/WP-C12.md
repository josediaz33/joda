# WP-C12 — Módulo inventario: unidades serializadas

**Estado:** ☑ hecho · **Bloque:** C · **Depende de:** C10 · [Índice](../../backlog.md)

## Paquete

Módulo inventario: unidades serializadas

## Criterio de aceptación

RF-INV-10; serial único por tenant. Además, RN-SER-02 (la variante tiene que ser `is_serialized`) y RN-SER-03 (las unidades registradas de un lote no superan su `qty_initial`, contando las vendidas), con el lote bloqueado antes de contar; y que la unidad sea de la variante de su lote, impuesto por la base

## Resolución (resumen)

**Resolución (C12, 2026-09-29, rama `feat/c11-c12-lot-opening-serials`).** RF-INV-10: administración de unidades serializadas. `inventory.serial.create` (alta), `inventory.serial.list` (por número de serie, lote o variante, con cursor) e `inventory.serial.history` (trazabilidad: la unidad y los […]

- **Invariante en la base** (`0029_serialized_unit_lot_variant.sql`): la variante de una unidad es la de su lote (RN-SER-04). FK compuesta `(lot_id, variant_id, tenant_id)`, el mismo patrón que B08c para los movimientos, no un trigger: declarativa y falla cerrado por construcción. Invariantes […]

_Texto completo (2 nota(s)): `git show 0eb6316:docs/backlog.md`, líneas 887–894._

## Ver también

- La nota de [WP-C11](WP-C11.md) también menciona a este WP.
