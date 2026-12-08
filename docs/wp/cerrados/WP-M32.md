# WP-M32 — Backlog por debajo de 40 KB (límite de WP-M31)

**Estado:** ☑ hecho · **Bloque:** C · **Depende de:** — · [Índice](../../backlog.md)

## Paquete

`docs/backlog.md` vuelve a pesar menos de 40 KB (41.128 bytes al abrirlo)

## Criterio de aceptación

`wc -c docs/backlog.md` da menos de 40.000 bytes. Se logra acortando la prosa del índice (las convenciones y la introducción) o moviendo el texto largo a los archivos de los WP, sin cambiar el estado ni el ID de ninguna fila. La tabla no se realinea entera con Prettier (ninguna celda más ancha que la de su columna). `pnpm format:check` queda en verde.

## Resolución

**Resolución (M32, 2026-12-08, docs sin cambio de comportamiento).**

- `docs/backlog.md` pasó de 41.403 a ~38,8 KB solo con prosa: la introducción quedó en un párrafo, y las convenciones, «Cómo tomar un paquete», las metas de cada bloque y el camino crítico se movieron a `docs/wp/README.md`. El párrafo del bloque I apunta a `wp/notas-bloque-I.md`, que ya lo tenía.
- Ninguna línea de tabla cambió salvo el estado de M32 y M33 (comparado con `diff` de las filas antes y después): ningún ID, estado ni ancho de columna, así que Prettier no re-alinea ninguna tabla y no choca con ramas abiertas.
- Margen para el bloque: ~1,2 KB, unas ocho filas nuevas. Bajar más exige acortar celdas y re-alinear tablas enteras: queda para cuando haga falta.

**PRs:** [#149](https://github.com/josediaz33/joda/pull/149)
