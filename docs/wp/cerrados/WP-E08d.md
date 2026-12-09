# WP-E08d — Pedido: total estimado antes de crear

**Estado:** ☑ hecho · **Bloque:** E · **Depende de:** E08 · [Índice](../../backlog.md)

## Paquete

Mostrar en `/ventas/nueva` el total del pedido mientras se arma, y mandarlo como `totalPyg`

## Criterio de aceptación

Hallazgo de E08. El pedido se crea sin `totalPyg` y el total aparece recién en el detalle. Criterio: calcular subtotal, descuento, IVA incluido y total en vivo con `priceSaleOrder` de `packages/domain` (precedente de `docs/frontend-spec.md` §8.8: se reusa la función, nunca una copia), mostrarlos junto a las líneas y enviar el `totalPyg` que se vio, para que RN-VTA-01 rechace un precio que cambió entremedio (`VALIDATION_TOTAL_MISMATCH`, con el mensaje en español y la relectura del catálogo). Tests de la pantalla.

## Resolución (resumen)

**Resolución (E08d, 2026-12-08; PR de la rama [`feat/e08d-total-estimado`](https://github.com/josediaz33/joda/pulls?q=is%3Apr+head%3Afeat%2Fe08d-total-estimado), sin migraciones ni cambios de API).** RN-VTA-01, RN-IVA-01…04, caso borde 19.

- **Cuenta:** `components/sales/saleEstimate.ts` llama a `priceSaleOrder` de `@joda/domain` con el precio y la tasa de IVA de cada variante del catálogo (§8.8); no hay aritmética de dinero propia en el admin.
- **Pantalla:** sección «Total estimado» con subtotal, descuento, total, IVA 10% y 5% incluidos y exento (mismo orden que el detalle), en vivo y con `aria-live`. Solo aparece con TODAS las líneas completas: un total parcial no es el que se manda.
- **Envío:** `totalPyg` sale de la misma cuenta que se ve. Un descuento mayor al subtotal (o un subtotal sobre el máximo técnico) se marca y no se envía.
- **Precio cambiado:** `VALIDATION_TOTAL_MISMATCH` muestra un mensaje en español, relee el catálogo (`sale-new-products`) y el total se recalcula solo; el siguiente envío manda el total nuevo.
- **Pruebas:** unitarias de `estimateSaleOrder` y de la pantalla (total en vivo, dos líneas, descuento excesivo, relectura tras el rechazo); el humo de ventas verifica que el total estimado es el precio de lista, que viaja como `totalPyg` y que el detalle muestra el mismo.
