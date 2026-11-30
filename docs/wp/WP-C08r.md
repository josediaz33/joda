# WP-C08r — Decidir con José qué pasa al ocultar la última variante…

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C08n · [Índice](../backlog.md)

## Paquete

Decidir con José qué pasa al ocultar la última variante visible, o dejar en cero el precio de la última con precio, de un producto ya publicado

## Criterio de aceptación

Queda abierto por la decisión de WP-C08n: lo que exige publicar es una condición del acto de publicar, no un invariante. Hoy `catalog.variant.setVisibility` y `catalog.variant.update` lo permiten y el producto sigue publicado sin nada que comprar (RN-CAT-03, «qué no dice»). Opciones: impedirlo con un 409, despublicar el producto al hacerlo, o dejarlo y avisar en el admin. Hasta que José decida rige lo de hoy La misma ventana existe dentro de `publishProduct` (hallazgo de #106): entre leer las variantes y escribir `published_at`, un `setVisibility(false)` o un precio a cero concurrente puede dejar publicado un producto sin variante vendible; no es un estado nuevo, es el mismo que este WP deja abierto
