# WP-E17b — Pasada responsiva: ventas y caja

**Estado:** ☐ pendiente · **Bloque:** E · **Depende de:** E16 · [Índice](../backlog.md)

## Paquete

Pasada responsiva (2 de 3) sobre las pantallas de ventas y caja.

## Criterio de aceptación

- Pantallas: ventas (lista, nuevo pedido, detalle), cobradas sin entrega y caja. Hoy la tabla de ventas se corta a 360 px y se desplaza dentro de su caja.
- El admin se usa desde el celular y la computadora: responsivo de 360 px a escritorio, tablas que pasan a tarjetas en pantallas angostas, objetivos táctiles de 44 px como mínimo, formularios de una columna en el celular y sin scroll horizontal de página (`docs/frontend-spec.md` §3.4 y §7).
- El PR trae capturas antes y después a 360 px y a 1280 px (en una rama `capturas/`, no en la del PR), solo con datos de muestra.
- Ningún spec quedó excluido del proyecto móvil de Playwright en WP-E14 (`pnpm e2e:smoke:movil`): estas pantallas deben seguir pasando ahí, y una pantalla nueva no se excluye sin anotarlo acá.
