# WP-E05i — Edición de producto: mandar solo lo que cambió

**Estado:** ☐ pendiente · **Bloque:** E · **Depende de:** E05f · [Índice](../backlog.md)

## Paquete

Los campos comunes del producto y los demás formularios de edición viajan enteros

## Criterio de aceptación

Resto de WP-E05g (6). WP-E05f manda solo los campos cambiados del detalle del reloj; nombre, slug, descripción, marca, categorías, etiquetas, los detalles de perfume y de accesorio y los otros formularios de edición del admin siguen viajando enteros, así que corregir un campo pisa lo que otra persona haya cambiado en los demás con el formulario abierto. El criterio: el mismo trato que E05f (comparar contra los `defaultValues` del formulario) y una prueba por formulario de que tocar un campo manda solo ese. `RequiresSerialNotice` todavía compara contra la prop `product` y no contra los `defaultValues` (hoy la pantalla pasa un snapshot)

## A resolver antes de extender el payload parcial a perfumes y accesorios

Hallazgo de la revisión de #158. Hasta E05f, el guardado de un reloj siempre escribía `watch_details`, y ese bloqueo de fila ponía en fila dos guardados simultáneos del mismo producto. Sin cambios en el detalle ya no se escribe: los dos pueden chocar en `replaceProductCategories` (borrar e insertar), con un error por la PK de `product_categories` o por `product_categories_one_primary`, en vez de que gane el último. Perfumes y accesorios hoy siguen mandando su detalle; antes de hacerlos parciales, la API tiene que serializar el guardado (por ejemplo, bloqueando la fila del producto al empezar) o responder un conflicto claro, con su prueba de concurrencia. Es nivel CRÍTICO (bloqueos y concurrencia)
