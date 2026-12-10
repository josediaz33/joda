# WP-E05i — Edición de producto: mandar solo lo que cambió

**Estado:** ☐ pendiente · **Bloque:** E · **Depende de:** E05f · [Índice](../backlog.md)

## Paquete

Los campos comunes del producto y los demás formularios de edición viajan enteros

## Criterio de aceptación

Resto de WP-E05g (6). WP-E05f manda solo los campos cambiados del detalle del reloj; nombre, slug, descripción, marca, categorías, etiquetas, los detalles de perfume y de accesorio y los otros formularios de edición del admin siguen viajando enteros, así que corregir un campo pisa lo que otra persona haya cambiado en los demás con el formulario abierto. El criterio: el mismo trato que E05f (comparar contra los `defaultValues` del formulario) y una prueba por formulario de que tocar un campo manda solo ese
