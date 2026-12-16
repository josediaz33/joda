# WP-E17b — Pasada responsiva: ventas y caja

**Estado:** ☑ hecho · **Bloque:** E · **Depende de:** E16 · [Índice](../../backlog.md)

## Paquete

Pasada responsiva (2 de 3) sobre las pantallas de ventas y caja.

## Criterio de aceptación

- Pantallas: ventas (lista, nuevo pedido, detalle), cobradas sin entrega y caja. Hoy la tabla de ventas se corta a 360 px y se desplaza dentro de su caja.
- El admin se usa desde el celular y la computadora: responsivo de 360 px a escritorio, tablas que pasan a tarjetas en pantallas angostas, objetivos táctiles de 44 px como mínimo, formularios de una columna en el celular y sin scroll horizontal de página (`docs/frontend-spec.md` §3.4 y §7).
- El PR trae capturas antes y después a 360 px y a 1280 px (en una rama `capturas/`, no en la del PR), solo con datos de muestra.
- Ningún spec quedó excluido del proyecto móvil de Playwright en WP-E14 (`pnpm e2e:smoke:movil`): estas pantallas deben seguir pasando ahí, y una pantalla nueva no se excluye sin anotarlo acá.

## Resolución

- Solo presentación: ni permisos, ni API, ni cálculos, ni migraciones; los importes siguen saliendo de `packages/ui/format`.
- Reutiliza el patrón de E17: `CardTable` (lista de ventas, líneas del pedido, «Cobradas sin entrega», movimientos y arqueos de la caja) y `touch.ts` (`TOUCH_FIELD`, `TOUCH_LINK`, `DIALOG_HEADER`). La lista de ventas ya no se desplaza dentro de su caja: tarjetas por debajo de 768 px y tabla desde ahí.
- Campos de 44 px y letra de 16 px en pedido nuevo, buscador de cliente, filtro de estado, caja y los diálogos (motivo, seña, replanificar); enlaces «Ventas» con objetivo de 44 px; opciones de tipo y moneda de la caja y casilla de la seña con 44 px; pies de diálogo apilados en el celular (mismo patrón de E17: el orden de Tab de los pies queda para E18).
- Venta rápida (E16) ya cumplía: solo se agregó al humo (celular y escritorio, hasta el diálogo de confirmación).
- Humo nuevo `e2e/specs/responsivo-ventas.spec.ts` con `expectResponsive` (5 pruebas: dueño, detalle con seña y sus 5 diálogos, sin entrega y replanificar, caja cerrada y abierta, vendedor). Sobre `origin/main` falla en celular (enlaces de 42×69 px, campos de 42 px, sin tarjetas); con el cambio pasa en los dos tamaños. Ningún spec excluido del proyecto móvil.
- Humo de `ventas`, `caja`, `venta-rapida`, `responsivo-ventas` y `responsivo-inventario`: 20 de 20 en escritorio y 20 de 20 en celular.
- Los helpers nuevos dejan todo como estaba (seña devuelta entera, ventas sin entrega anuladas, caja cerrada); cada corrida suma al historial una seña en cero.
- PR: [#167](https://github.com/josediaz33/joda/pull/167).
