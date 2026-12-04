# WP-E08d — Pedido: total estimado antes de crear

**Estado:** ☐ pendiente · **Bloque:** E · **Depende de:** E08 · [Índice](../backlog.md)

## Paquete

Mostrar en `/ventas/nueva` el total del pedido mientras se arma, y mandarlo como `totalPyg`

## Criterio de aceptación

Hallazgo de E08. El pedido se crea sin `totalPyg` y el total aparece recién en el detalle. Criterio: calcular subtotal, descuento, IVA incluido y total en vivo con `priceSaleOrder` de `packages/domain` (precedente de `docs/frontend-spec.md` §8.8: se reusa la función, nunca una copia), mostrarlos junto a las líneas y enviar el `totalPyg` que se vio, para que RN-VTA-01 rechace un precio que cambió entre medio (`VALIDATION_TOTAL_MISMATCH`, con el mensaje en español y la relectura del catálogo). Tests de la pantalla.
