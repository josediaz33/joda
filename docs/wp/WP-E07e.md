# WP-E07e — Humo de fraccionamiento repetible: el drenaje cancela

**Estado:** ☐ pendiente · **Bloque:** E · **Depende de:** E07c, C13c · [Índice](../backlog.md)

## Paquete

Humo de fraccionamiento repetible: el drenaje cancela

## Criterio de aceptación

`drainSmokeDecantOrders` ejecuta hoy las órdenes sobrantes y cancela los pedidos del humo que quedaron sin cobrar. Desde WP-C19g (ejecutar exige el pedido `paid`) el humo planifica, **cobra** (`sales.order.confirm`) y recién ahí ejecuta, así que cada corrida deja un pedido `paid` con su orden `done`, que **no se puede cancelar**: solo se anula con la anulación de la venta (WP-C21b, que hoy rechaza las órdenes `done`). Este WP debe, o esperar a C21b para anular esos pedidos, o limitar la acumulación de otra forma (reusar un pedido, limpiar por SQL en el entorno de humo, o aceptar el crecimiento y documentarlo en `docs/runbooks/entorno-local.md`). Criterio: `pnpm e2e:smoke --repeat-each=30` en verde, y el granel consumido repuesto por `restoreSmokeBulk`.
