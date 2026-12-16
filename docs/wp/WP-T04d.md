# WP-T04d — Cobro obligatorio al confirmar el pago y al recibir una seña

**Estado:** ☐ pendiente · **Bloque:** T · **Depende de:** T04, T06 · **Nivel:** CRÍTICO · [Índice](../backlog.md)

## Paquete

WP-T04 dejó `payment` **opcional** en `sales.order.confirm` y `sales.deposit.create` por compatibilidad (el humo e2e, un admin anterior): sin él se confirma el pago y no se mueve dinero. Cuando las pantallas de T06 lo manden siempre, volverlo obligatorio.

## Criterio de aceptación

- `confirmSaleOrderInput` y `createCustomerDepositInput` exigen `payment`; se retira la rama sin cuenta de `confirmInTransaction` y de `createInTransaction`, y de la venta rápida (`QuickSale.tsx`: «sin cuenta donde cobrar»).
- El humo e2e (`e2e/helpers/sales.ts`) y los tests que confirman sin `payment` pasan a mandarlo; un pedido pagado sin cobro a una cuenta deja de ser posible por la API.
- Una venta cobrada antes (sin cuenta) sigue siendo válida y su anulación sigue bloqueada (WP-C21c).
