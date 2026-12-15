# WP-E16 — Venta rápida de mostrador

**Estado:** ☑ hecho · **Bloque:** E · **Depende de:** E14, E08 · [Índice](../../backlog.md)

## Paquete

Una sola pantalla para la venta de mostrador más frecuente, sobre la API de ventas que ya existe.

## Criterio de aceptación

- Buscar producto, cantidad, cliente opcional, medio de pago y confirmar, sin salir de la pantalla.
- Usa los procedimientos y esquemas de `packages/contracts` que ya usa `/ventas/nueva`; sin migraciones ni procedimientos de escritura nuevos. El precio y el total los decide el servidor.
- La confirmación manda `Idempotency-Key` y la reutiliza al reintentar (`docs/api-conventions.md` §5, WP-E13).
- Agrega su entrada «Venta rápida» al grupo «Ventas» en `apps/admin/src/navigation.ts`, su ruta con `Guard` en `App.tsx` y su chunk en `scripts/check-route-chunks.mjs`.
- Nivel CRÍTICO (dinero). El admin se usa desde el celular y la computadora: responsivo de 360 px a escritorio, tablas que pasan a tarjetas en pantallas angostas, objetivos táctiles de 44 px como mínimo, formularios de una columna en el celular y sin scroll horizontal de página (`docs/frontend-spec.md` §3.4 y §7).
- El PR trae capturas antes y después a 360 px y a 1280 px (en una rama `capturas/`, no en la del PR), solo con datos de muestra.

## Resolución

- Ruta `/ventas/rapida` («Venta rápida», `sales.order:write`, `sales.order:read` y `catalog.product:read`): `routes/QuickSale.tsx`.
- Secuencia crear → reservar → confirmar en `components/sales/quickSale.ts`, sin cambios de API ni de base. El intento se guarda en `localStorage` por usuario (visible en otras pestañas, con Web Locks) y se retoma desde el estado real del pedido. Un carrito armado antes de que otra pestaña mueva una venta se vacía.
- La clave de idempotencia solo existe en la confirmación y se reutiliza; la creación se protege con una referencia en las notas (WP-E16b).
- El medio de pago queda como nota del historial: no hay cobro ni movimiento de caja. WP-T04 debe pedir acá la cuenta destino.
- Un decant queda cobrado y pendiente de fraccionar; la entrega no se registra.
- «Nuevo pedido» comparte catálogo, selector de serie y total estimado con la pantalla nueva.
- Decisiones provisionales: [WP-E16](../../decisiones/WP-E16.md).
- PR: [#163](https://github.com/josediaz33/joda/pull/163).
