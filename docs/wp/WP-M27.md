# WP-M27 — formatQuantity pluraliza por el valor absoluto

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** E03 · [Índice](../backlog.md)

## Paquete

`formatQuantity` pluraliza por el valor absoluto («-1 unidad»)

## Criterio de aceptación

Hoy `formatQuantity(-1, "unit")` da «-1 unidades» porque compara `value === 1`; el admin lo esquiva en `safeQuantity` (WP-E06). Corregir la raíz en `packages/ui/src/format/quantity.ts` con su prueba y quitar el esquive.
