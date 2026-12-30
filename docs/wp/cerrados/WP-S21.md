# WP-S21 — Checkout por pasos

**Estado:** ☑ hecho · **Bloque:** S · **Depende de:** S03, S13 · **Nivel:** NORMAL · [Índice](../../backlog.md)

## Paquete

`/pedido` en tres pasos: Entrega, Pago, Revisar y enviar (pedido de José).

## Criterio de aceptación

- Barra de progreso; retiro, delivery y pago como tarjetas con ícono y explicación; zonas a un clic si son pocas; «Editar» en cada bloque del repaso.
- Resumen con foto por producto, siempre visible en escritorio y plegable en celular con el total; botón principal fijo abajo en celular.
- Valida al avanzar con el error junto al campo; volver no pierde datos; «atrás» vuelve un paso; foco al título de cada paso.
- Sin cambios en `parseOrderForm`, control de precio, mensaje ni confirmación; ningún dato personal guardado en el navegador.

## Resolución

- Pasos en `components/pedido/` y `lib/cart/checkout-steps.ts`; en `history.state` viaja solo el número de paso.
- El índice público del carrito suma `image` (miniatura propia del sitio) para el resumen.
- Cubierto por `e2e/storefront/pedido.spec.ts` y pruebas unitarias; DESIGN.md «Checkout».
- Decisiones: confirmadas por José el 2026-12-29; sin filas abiertas. PR: [#197](https://github.com/josediaz33/joda/pull/197).
