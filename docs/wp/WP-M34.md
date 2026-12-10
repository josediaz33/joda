# WP-M34 — Foco visible de los botones con forced-colors

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** M17 · [Índice](../backlog.md)

## Paquete

El foco de los botones de `@joda/ui` no se ve en modo de alto contraste

## Criterio de aceptación

Hallazgo de WP-M17. `packages/ui/src/primitives/button.tsx` usa `outline-none` más `ring` (una sombra), y con `forced-colors: active` el navegador descarta las sombras: el botón enfocado no se distingue. El criterio: el foco se ve también en ese modo (por ejemplo `outline-hidden` en lugar de `outline-none`, en los botones y en las demás primitivas que hagan lo mismo), comprobado en Playwright con `forcedColors: "active"` sin cambiar el aspecto normal
