# WP-E17 — Pasada responsiva: catálogo e inventario

**Estado:** ☑ hecho · **Bloque:** E · **Depende de:** E14 · [Índice](../../backlog.md)

## Paquete

Pasada responsiva (1 de 3) sobre las pantallas de catálogo e inventario.

## Criterio de aceptación

- Pantallas: catálogo, categorías, inventario (y detalle de lote), fraccionamiento y relojes devueltos.
- El admin se usa desde el celular y la computadora: responsivo de 360 px a escritorio, tablas que pasan a tarjetas en pantallas angostas, objetivos táctiles de 44 px como mínimo, formularios de una columna en el celular y sin scroll horizontal de página (`docs/frontend-spec.md` §3.4 y §7).
- El PR trae capturas antes y después a 360 px y a 1280 px (en una rama `capturas/`, no en la del PR), solo con datos de muestra.
- Ningún spec quedó excluido del proyecto móvil de Playwright en WP-E14 (`pnpm e2e:smoke:movil`): estas pantallas deben seguir pasando ahí, y una pantalla nueva no se excluye sin anotarlo acá.

## Resolución

- Solo presentación: ni permisos, ni API, ni cálculos, ni migraciones.
- Componente reutilizable `CardTable` (`apps/admin/src/components/layout/CardTable.tsx` + `cardTable.css`): una sola copia del DOM; por debajo de 768 px cada fila es una tarjeta con el rótulo de su columna (`data-label`), con `role` explícitos para conservar la semántica de tabla. Lo usan las unidades serializadas, el historial del lote y los relojes devueltos. E17b y E17c lo reutilizan; E18 unifica si hace falta.
- `components/layout/touch.ts`: `TOUCH_FIELD` (44 px y letra de 16 px), `TOUCH_LINK` y `DIALOG_HEADER` (el título no queda bajo el botón «Cerrar»).
- Catálogo: variantes apiladas con sus acciones en una fila; categorías con sangría corta; diálogos con campos de 44 px y pie del formulario de producto sin hueco; fraccionamiento con botones a todo el ancho; datos del lote en dos columnas.
- Medido a 360 px con las capturas: 0 objetivos por debajo de 44 px y 0 scroll horizontal (de página o interno) en las 13 vistas; escritorio sin cambios visibles.
- Humo de `catalog`, `fraccionamiento`, `inventario`, `inspeccion` y `foco` en escritorio y en celular: 15 de 15 en cada uno. Ningún spec excluido.
- PR: [#165](https://github.com/josediaz33/joda/pull/165).
