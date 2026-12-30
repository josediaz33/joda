# WP-S28 — Buscador

**Estado:** ☑ hecho · **Bloque:** S · **Depende de:** S27 · **Nivel:** NORMAL · [Índice](../../backlog.md)

## Paquete

Buscador según `Mj4` (`MEJORAS-UI.md` §5).

## Criterio de aceptación

- El panel baja y el resto se oscurece; siluetas solo si el índice tarda; resultados en cascada (el último a no más de unos 250 ms) con la coincidencia resaltada.
- Se conservan teclado, Escape, foco, el botón Atrás en móvil y el estado de error.

## Contexto del bloque

Mejoras de interfaz aprobadas (`joda-images/03-maqueta/MEJORAS-UI.md`); el sistema de color, íconos y avisos viene de [S24](WP-S24.md).

## Resolución

- `header-search.tsx` y `search-results.tsx`: panel que baja, fondo oscurecido, filas de 80px como `Mj4` (nombre, «marca, familia», precio) y salida al catálogo como botón.
- Siluetas solo si el índice tarda más de 250 ms; cascada con Web Animations (`use-cascade.ts`), el último a 240 ms como mucho, una vez por vista.
- Coincidencia con `mark` (`lib/search/highlight.ts`): el texto accesible no cambia.
- El ancho del panel decide la forma de la fila (consulta de contenedor); alineación cubierta por `buscador.spec.ts`.
- Teclado, Escape, foco, «atrás» en celular, error y «menos movimiento», sin cambios de comportamiento.
- Se conservaron «Desde», el conteo en la salida al catálogo y los grupos «Los más pedidos» y «Explorar».

**PR:** [rama feat/s28-buscador](https://github.com/josediaz33/joda/pulls?q=head%3Afeat%2Fs28-buscador)
