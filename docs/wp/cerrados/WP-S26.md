# WP-S26 — Encabezado e inicio

**Estado:** ☑ hecho · **Bloque:** S · **Depende de:** S25 · **Nivel:** NORMAL · [Índice](../../backlog.md)

## Paquete

Encabezado e inicio según `AyInicio` (`MEJORAS-UI.md` §4; `ESTRUCTURA.md` manda en la estructura).

## Criterio de aceptación

- Encabezado transparente solo sobre el banner, con texto claro u oscuro según cada slide (el de Decants es claro); al bajar queda fijo, compacto y sólido. Sólido en las demás páginas.
- En celular, el buscador siempre a la vista.
- Franja superior, buscador, esquinas, flechas y puntos del banner según la maqueta; «Armar un combo» no se quita en silencio.
- La foto de decants no muestra fondo beige mientras carga.
- Con campaña y sin campaña. Lighthouse del inicio no baja.

## Resolución

- `header.tsx`: alto constante en la página y barra de adentro que compacta; un `IntersectionObserver`, sin escuchar el desplazamiento.
- El slider deja su color en `html[data-hero-tone]` (el script de vigencias lo pone antes de hidratar); velo AA también a mitad del cambio.
- Banner a todo el ancho, franja sin íconos; lo pegado arriba (filtros, columna, foto, resumen) va bajo la cabecera.
- El lugar bajo la cabecera es `scroll-margin-top` del contenido; contraste y puntos del banner quedan cubiertos por `encabezado.spec.ts`.
- De paso: el nombre cortado en las tapas de «Elegí tu estilo» entre 701 y 1000 px (venía de antes).
- Decisiones: [decisiones/WP-S26.md](../../decisiones/WP-S26.md).

**PR:** [#207](https://github.com/josediaz33/joda/pull/207)
