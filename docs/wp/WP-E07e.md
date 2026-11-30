# WP-E07e — Humo de fraccionamiento repetible: el drenaje cancela

**Estado:** ☐ pendiente · **Bloque:** E · **Depende de:** E07c, C13c · [Índice](../backlog.md)

## Paquete

Humo de fraccionamiento repetible: el drenaje cancela

## Criterio de aceptación

`drainSmokeDecantOrders` ejecuta hoy las órdenes sobrantes (no hay cancelación todavía): cuando exista `inventory.decant.cancel` (WP-C13c) pasa a cancelarlas y los pedidos del humo dejan de acumularse en `awaiting_payment`. Criterio: `pnpm e2e:smoke --repeat-each=30` en verde, y el granel consumido repuesto por `restoreSmokeBulk`.
