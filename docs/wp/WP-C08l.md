# WP-C08l — Alta de producto y reubicación de categorías sin…

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C08, E05b · [Índice](../backlog.md)

## Paquete

Alta de producto y reubicación de categorías sin interbloqueo

## Criterio de aceptación

Hallazgo de la revisión cruzada de #94 (ronda 2). `replaceProductCategories` inserta en el orden en que el cliente mandó `categoryIds` y cada fila toma `FOR KEY SHARE` sobre su categoría; reubicar una categoría hace `UPDATE` de `path` (columna de un índice único: bloqueo `FOR UPDATE`) sobre todo su subárbol. Un producto con dos o más categorías de ese subárbol puede interbloquearse con el movimiento; probabilidad baja, sin corrupción de datos. El criterio: `replaceProductCategories` inserta en orden ascendente de `category_id`, y `40P01` se mapea en `errorMapper` a un error reintentable en vez de un 500, con su test
