# WP-E17c — Pasada responsiva: compras, administración e ingreso

**Estado:** ☑ hecho · **Bloque:** E · **Depende de:** E14 · [Índice](../../backlog.md)

## Paquete

Pasada responsiva (3 de 3) sobre las pantallas de compras, administración e ingreso.

## Criterio de aceptación

- Pantallas: compras (y detalle de orden y de recepción), recepción, sourcing, usuarios, roles, contabilidad, ingreso y segundo factor.
- El admin se usa desde el celular y la computadora: responsivo de 360 px a escritorio, tablas que pasan a tarjetas en pantallas angostas, objetivos táctiles de 44 px como mínimo, formularios de una columna en el celular y sin scroll horizontal de página (`docs/frontend-spec.md` §3.4 y §7).
- El PR trae capturas antes y después a 360 px y a 1280 px (en una rama `capturas/`, no en la del PR), solo con datos de muestra.
- Ningún spec quedó excluido del proyecto móvil de Playwright en WP-E14 (`pnpm e2e:smoke:movil`): estas pantallas deben seguir pasando ahí, y una pantalla nueva no se excluye sin anotarlo acá.

## Resolución

- Solo presentación: ni permisos, ni API, ni cálculos, ni migraciones; los textos que usan los e2e no cambiaron.
- `CardTable` (de E17) suma `stacked` en `CardTableCell`: en la tarjeta el rótulo va arriba y el campo a todo el ancho (para celdas con campos editables). Con él, el sourcing (líneas con 8 a 10 columnas y campos) y la recepción del depósito son una tarjeta por línea, sin perder ningún dato.
- Pasan a `CardTable`: órdenes de compra, líneas de la orden, líneas de una recepción (cerrada y borrador con costo puesto en vivo, con y sin gastos manuales), líneas a recibir del depósito, proyección guardada del sourcing y usuarios. La «matriz de permisos» de roles ya eran listas y casillas en una columna: solo se llevaron a 44 px.
- Campos con `TOUCH_FIELD`, enlaces con `TOUCH_LINK`, encabezados de diálogo con `DIALOG_HEADER`, pies de diálogo y botones principales a todo el ancho en el celular; ingreso, segundo factor e inscripción con campos de 44 px. Contabilidad es un marcador de WP-E10: sin cambios.
- Trampa: un `sr-only` (absoluto) dentro de un `th` sin `relative` se ubica fuera del contenedor con scroll y alarga la página (77 px en el sourcing a 1280 px).
- Spec nuevo `e2e/specs/responsivo-compras.spec.ts` (`expectResponsive`, escritorio y celular): ingreso, verificación e inscripción (simulada), compras, orden y su diálogo, recepción en borrador y su confirmación, recepción cerrada (borrador cancelado: misma tabla que la contabilizada, que el humo no ejecuta), depósito, sourcing y conversión, usuarios, roles (alta y edición) y contabilidad. Ningún spec excluido del proyecto móvil.
- Medido con capturas a 360 px y 1280 px (antes y después): sin scroll horizontal de página y sin objetivos de menos de 44 px.
- Fuera de alcance (E18): orden de Tab invertido en los pies de diálogo del celular (`flex-col-reverse`), y botón «Cerrar» no fijo en diálogos largos.
- PR: [#168](https://github.com/josediaz33/joda/pull/168).
