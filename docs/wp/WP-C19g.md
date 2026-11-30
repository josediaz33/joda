# WP-C19g — Política de ejecutar un decant antes del cobro y pedido trabado

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C19b, C13c · [Índice](../backlog.md)

## Paquete

Política de ejecutar un decant antes del cobro y pedido trabado

## Criterio de aceptación

Hallazgo de la revisión de #124 (M-2). Ejecutar un decant con la venta en `awaiting_payment` es conducta de C13 (`plan` acepta ese estado), no de C19b, y deja una orden `done` que traba cancelar el pedido (`CONFLICT_SALE_ORDER_HAS_DECANT_ORDERS`, `sales/service.ts`) porque C13c no cancela una `done`: los movimientos ya están en el ledger. **A decidir por José:** (a) exigir la venta `paid` para ejecutar (409 si no; rompe el humo e2e y E07c, hay que ajustarlos) o permitirlo y definir cómo se anula lo ejecutado (reversión del consumo, C21); (b) cómo se destraba un pedido con orden `done` que no se cobró. Verificable: una prueba de integración por la política elegida (ejecutar con la venta sin cobrar → 409 o camino de anulación) y una de cancelar el pedido en ese estado. Mientras convivan órdenes ejecutadas antes del cobro, el `increment` de `updateOrderStatus` (WP-C19b) sigue siendo necesario.
