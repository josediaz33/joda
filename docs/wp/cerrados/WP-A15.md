# WP-A15 — packages/domain/decant,…

**Estado:** ☑ hecho · **Bloque:** A · **Depende de:** A07 · [Índice](../../backlog.md)

## Paquete

`packages/domain/decant`, `packages/domain/inventory/allocation.ts`: completar la validación de origen del granel

## Criterio de aceptación

`LotSnapshot` expone `variantType` y `uom`; un `LotSnapshot` de lote SELLADO en `open_for_decant` es rechazado por `planDecant` (ver nota debajo de la tabla)

## Resolución (resumen)

**WP-A15 (completar la validación de origen) — implementarla y verificarla contra un lote real son dos cosas distintas.** `LotSnapshot` no expone `variantType` ni `uom` hoy; agregarlos y validarlos junto con el `status` es lo que hace falta para que `assertBulkLotIsDecantable` rechace de verdad un […]

_Texto completo (1 nota(s)): `git show 0eb6316:docs/backlog.md`, líneas 62–62._
