# WP-C32 — Marcas e imágenes de producto

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** E05 · **Nivel:** NORMAL · [Índice](../backlog.md)

## Paquete

Dos huecos del catálogo nuevo ([paridad](../paridad-v2.md)): la marca existe en la base (`brands`) y en `product.create`, pero **no hay cómo listar, crear ni elegir una marca** (ni en la API ni en el formulario); y las imágenes solo se **suben** (`POST /media/products`), no se quitan.

## Criterio de aceptación

- Listar, crear y renombrar marcas, y elegirla (o crearla) en el formulario del producto. El v2 exige la marca en cada producto.
- Ver las imágenes de un producto, quitar una y elegir la principal.
- Permisos de catálogo, contratos Zod `.strict()`, auditoría.

Si las políticas de la base no alcanzan para escribir `brands` o `product_media` (hace falta migración), el WP pasa a CRÍTICO.

## Preguntas abiertas

- ¿La marca es obligatoria al crear un producto, como en el v2?
- Quitar una imagen: ¿se borra el archivo o solo el vínculo?
