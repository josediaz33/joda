# WP-S20 — Filtros a un clic

**Estado:** ☑ hecho · **Bloque:** S · **Depende de:** S19 · **Nivel:** NORMAL · [Índice](../../backlog.md)

## Paquete

Filtros del catálogo a un clic (pulido de la tienda, pedido de José).

## Criterio de aceptación

- Escritorio: columna fija a la izquierda, sin botón «Filtros» ni desplegables; cada opción es un botón con su cantidad (un clic aplica, otro quita).
- Orden: Género, Tipo, Tamaño, Precio, Familia olfativa, Marca (8 con más productos, «Ver más» y buscador).
- Celular: fila deslizable de accesos rápidos, fija al bajar; «Más filtros» abre un panel inferior con «Ver N productos».
- En Relojes no se muestran los filtros que no aplican.
- Se mantienen las URLs, los filtros activos con su X y «Limpiar todo»; el orden sigue disponible.

## Resolución

- `components/catalog-filters.tsx` (grupos, fila y panel); cantidades y marcas en `lib/catalog/filters.ts`, con prueba de que cada cantidad es la que se ve al aplicar.
- `?filtros=1` se ignora (ya no hay panel que abrir en escritorio).
- Detalle en [DESIGN.md](../../../apps/storefront/DESIGN.md), «Catalog filters».
- Decisiones: [decisiones/WP-S20.md](../../decisiones/WP-S20.md). PR: [rama `feat/s20-filtros`](https://github.com/josediaz33/joda/pulls?q=head%3Afeat%2Fs20-filtros).
