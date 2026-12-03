# WP-C19g — Política de ejecutar un decant antes del cobro y pedido trabado

**Estado:** ☑ hecho · **Bloque:** C · **Depende de:** C19b, C13c · [Índice](../../backlog.md)

## Paquete

Política de ejecutar un decant antes del cobro y pedido trabado

## Criterio de aceptación

Hallazgo de la revisión de #124 (M-2). Ejecutar un decant con la venta en `awaiting_payment` es conducta de C13 (`plan` acepta ese estado), no de C19b, y deja una orden `done` que traba cancelar el pedido (`CONFLICT_SALE_ORDER_HAS_DECANT_ORDERS`, `sales/service.ts`) porque C13c no cancela una `done`: los movimientos ya están en el ledger. **A decidir por José:** (a) exigir la venta `paid` para ejecutar (409 si no; rompe el humo e2e y E07c, hay que ajustarlos) o permitirlo y definir cómo se anula lo ejecutado (reversión del consumo, C21); (b) cómo se destraba un pedido con orden `done` que no se cobró. Verificable: una prueba de integración por la política elegida (ejecutar con la venta sin cobrar → 409 o camino de anulación) y una de cancelar el pedido en ese estado. Mientras convivan órdenes ejecutadas antes del cobro, el `increment` de `updateOrderStatus` (WP-C19b) sigue siendo necesario.

## Resolución

Decisión de José (2026-12-02), ahora en `docs/domain-rules.md` RN-FRA-03: un decant ligado a una línea de venta **solo se ejecuta con el pedido `paid`**; el decant para stock (sin línea) no tiene la restricción. La opción (a) del criterio; (b) deja de existir porque ya no se crean órdenes `done` con la venta sin cobrar.

- `executeWorkOrder` (`decant/service.ts`): lee el estado del pedido con su fila tomada (`lockSaleOrder` ahora lo devuelve) y, si no es `paid`, responde 409 `CONFLICT_SALE_ORDER_NOT_PAID` antes de escribir nada. Sin migración: depende de otra tabla y del momento, no es un invariante puro de la fila.
- Planificar e iniciar siguen aceptando `awaiting_payment`; solo la ejecución espera el cobro.
- Pruebas (integración, Postgres real): pedido sin cobrar / cancelado / anulado → 409 sin rastro; cobrado → ejecuta; decant para stock → ejecuta; carreras con cobro, anulación y cancelación del pedido; `v_balance_drift` en cero. Mutaciones comprobadas: guarda ausente, `awaiting_payment` aceptado, guarda sin mirar la línea, estado leído sin bloquear.
- Humo e2e (`e2e/helpers/decants.ts`): planifica, cobra con `sales.order.confirm` y recién ahí ejecuta; el barrido cancela los pedidos que quedaron sin cobrar. Las pruebas de C13c (cancelar la venta con una `done`) simulan la orden heredada.
- Decisiones: `docs/decisiones-provisionales.md` (solo `paid`, no los estados siguientes; las `done` heredadas siguen trabando con 409). Se retira la fila C19b que preguntaba esto.
- El `increment` del COGS en la confirmación queda como defensa (ya no hay costo previo de decant), con prueba de la orden heredada. Revisar la guarda cuando exista `paid → preparing`: WP-C19i. El humo deja un pedido `paid` por corrida: WP-E07e.

**PRs:** #136
