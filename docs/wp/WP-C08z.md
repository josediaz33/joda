# WP-C08z — Pulido de WP-C08m: hallazgos no bloqueantes de la…

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C08m · [Índice](../backlog.md)

## Paquete

Pulido de WP-C08m: hallazgos no bloqueantes de la revisión de #108

## Criterio de aceptación

(1) **Resuelto en WP-C08m (2026-10-23):** en `service.ts` quedó el docblock viejo de `assertSourceVariantExists` pegado encima de `SOURCE_VARIANT_OTHER_PRODUCT_ERROR`: dice «esa regla de negocio está sin decidir (WP-C08m)» y «no que sea del mismo producto, ni que no sea la propia», que ya es falso; borrarlo (el docblock de `assertSourceVariantUsable` lo cubre). (2) `assertSourceVariantUsable` vuelve a leer el producto con `findProductRow` (con todo su `PRODUCT_INCLUDE`) solo para mirar `status`, aunque `createVariant` ya lo leyó y `updateVariant` lo lee si el pedido trae `isSerialized`: pasar el `status` o la fila. (3) La lectura del producto no bloquea: un `archive` concurrente puede colarse entre el chequeo y la escritura; C08k, C08n y C08q cubren y prueban su carrera reteniendo la fila, acá no. (4) Reenviar el mismo origen que la variante ya tiene en un producto archivado da 400 (la prueba lo fija): decidir si «fijar» es «cambiar» (comparar con `existing.source_variant_id`) y dejarlo escrito; la frase de la doc «editar el resto de una variante de un producto archivado no pasa por ahí» vale solo si el pedido omite `sourceVariantId`. (5) La prueba de «otro producto» usa `.sort()`, `.find` y un `for` sobre las respuestas; cosmético. De la revisión de #110: (6) el título de la prueba del tipo promete rechazar sellado, insumo, tester y decant «al crear y al actualizar», y cada tipo se prueba por una sola vía (sellado al crear, los otros tres al actualizar): ajustar la redacción o cubrir las ocho combinaciones. (7) En la prueba de C08b, `moved` ya no mueve nada (reenvía el mismo granel) y duplica «el granel del mismo producto sigue siendo un origen válido»: renombrarla o fusionarlas. (8) Todo `catalog.variant.update` que reenvíe un `sourceVariantId` heredado que no sea granel (por ejemplo, de un ETL) da 400; es coherente con la regla, pero conviene dejarlo escrito junto con el ítem (4)

## Avance

**2026-12-08, [#PRNUM](https://github.com/josediaz33/joda/pull/PRNUM) (pulido liviano del catálogo).** Hechos: (5) la prueba de «otro producto» quedó en dos casos (alta y actualización) sin `.sort()`, `.find` ni `for`; (6) el título de la prueba del tipo dice qué vía prueba cada tipo; (7) la prueba de C08b ya no reenvía el mismo granel (lo cubre RN-CAT-06) y solo prueba que `null` quita el origen. **Siguen abiertos:** (2) pasar el `status` en vez de releer el producto, que conviene hacer junto con (3), la carrera con `archive` (concurrencia, nivel CRÍTICO); (4) es una decisión («fijar» el mismo origen, ¿es cambiar?) y (8) la acompaña.
