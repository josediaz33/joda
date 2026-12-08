# WP-M32 — Backlog por debajo de 40 KB (límite de WP-M31)

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** — · [Índice](../backlog.md)

## Paquete

`docs/backlog.md` vuelve a pesar menos de 40 KB (41.128 bytes al abrirlo)

## Criterio de aceptación

`wc -c docs/backlog.md` da menos de 40.000 bytes. Se logra acortando la prosa del índice (las convenciones y la introducción) o moviendo el texto largo a los archivos de los WP, sin cambiar el estado ni el ID de ninguna fila. La tabla no se realinea entera con Prettier (ninguna celda más ancha que la de su columna). `pnpm format:check` queda en verde.
