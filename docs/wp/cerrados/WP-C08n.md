# WP-C08n — Publicar exige un producto no archivado y al menos una…

**Estado:** ☑ hecho · **Bloque:** C · **Depende de:** C08g · [Índice](../../backlog.md)

## Paquete

Publicar exige un producto no archivado y al menos una variante visible con precio mayor que cero

## Criterio de aceptación

**Resuelto el 2026-10-12, decisión de José.** RN-CAT-03. `catalog.product.publish` rechaza con 409 un producto archivado (`CONFLICT_PRODUCT_ARCHIVED`, también si conservó `published_at`: se verifica antes de la salida por «ya publicado») y uno sin ninguna variante que sea `online_visible` **y** tenga `price_pyg > 0` en la misma variante (`CONFLICT_PRODUCT_WITHOUT_SELLABLE_VARIANT`); la imagen no es obligatoria; un `draft` y un `active` se publican. La escritura de `published_at` excluye a los archivados: si otro pedido archiva el producto mientras la publicación espera la fila, se rechaza (probado reteniendo la fila desde otra conexión). Las derivaciones del desarrollo se aceptaron en tanto son coherentes (conservar la fecha, despublicar sin tocar variantes); «publicar con cualquier `status`» queda acotada a `draft` y `active`. Las pruebas que publicaban un producto sin variantes ahora crean una variante visible con precio (`createPublishableAccessory`) o fijan `published_at` por SQL cuando la publicación es solo el escenario. **Qué es de José y qué del desarrollo** (WP-C08t): José decidió no archivado y al menos una variante visible con precio, sin imagen obligatoria; los códigos 409, «en la misma variante», el orden de los chequeos y la escritura condicional son del desarrollo. **Sigue sin decidir** qué pasa al ocultar la última variante visible de un producto ya publicado: WP-C08r. (Este ID identificó antes la carrera del alta de unidad con el apagado de `requires_serial`, retirada en #97 por quedar cubierta: el mensaje de f49f8e6 y las rondas de #97 lo usan en ese sentido.)

**PRs:** #97
