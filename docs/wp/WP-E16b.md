# WP-E16b — Idempotency-Key al crear el pedido de venta

**Estado:** ☐ pendiente · **Bloque:** E · **Depende de:** E16 · **Nivel:** CRÍTICO · [Índice](../backlog.md)

## Paquete

`sales.order.create` no acepta `Idempotency-Key` (`docs/api-conventions.md` §5). La venta rápida lo suple buscando el pedido por una referencia en las notas antes de recrearlo, que no cubre una petición todavía en vuelo.

## Criterio de aceptación

- `sales.order.create` usa `withIdempotentTx` como `sales.order.confirm`: la misma clave y cuerpo devuelven el pedido ya creado; cuerpo distinto, 409.
- Prueba de integración con dos creaciones simultáneas de la misma clave: un solo pedido.
- La venta rápida manda la clave y se quita `findByReference` (`apps/admin/src/components/sales/quickSale.ts`); «Nuevo pedido» también la manda.
- Al cerrar, se retira la fila correspondiente de `docs/decisiones/WP-E16.md`.
