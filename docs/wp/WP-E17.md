# WP-E17 — Pasada responsiva: catálogo e inventario

**Estado:** ☐ pendiente · **Bloque:** E · **Depende de:** E14 · [Índice](../backlog.md)

## Paquete

Pasada responsiva (1 de 3) sobre las pantallas de catálogo e inventario.

## Criterio de aceptación

- Pantallas: catálogo, categorías, inventario (y detalle de lote), fraccionamiento y relojes devueltos.
- El admin se usa desde el celular y la computadora: responsivo de 360 px a escritorio, tablas que pasan a tarjetas en pantallas angostas, objetivos táctiles de 44 px como mínimo, formularios de una columna en el celular y sin scroll horizontal de página (`docs/frontend-spec.md` §3.4 y §7).
- El PR trae capturas antes y después a 360 px y a 1280 px (en una rama `capturas/`, no en la del PR), solo con datos de muestra.
- Ningún spec quedó excluido del proyecto móvil de Playwright en WP-E14 (`pnpm e2e:smoke:movil`): estas pantallas deben seguir pasando ahí, y una pantalla nueva no se excluye sin anotarlo acá.
