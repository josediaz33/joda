# WP-G05 — Página de producto: selector de variante con precio por…

**Estado:** ☐ pendiente · **Bloque:** G · **Depende de:** G04 · [Índice](../backlog.md)

## Paquete

Página de producto: selector de variante con precio por mililitro, disponibilidad como estado

## Criterio de aceptación

RF-ECO-02; nunca se expone la cantidad exacta

**Consume `publicDecantAvailabilitySchema`** (`packages/contracts/src/decant.ts`: solo `variantId` y `state`), que se mantiene sin cambios por decisión de José (2026-12-02, antes WP-C13k punto 2). Si hace falta un procedimiento público o una vista `v_catalog_*` que lo alimente, se agrega en este WP o en uno de base que este cite; el esquema no se toca.
