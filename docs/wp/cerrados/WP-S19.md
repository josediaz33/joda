# WP-S19 — Correcciones de la tienda

**Estado:** ☑ hecho · **Bloque:** S · **Depende de:** S13 · **Nivel:** NORMAL · [Índice](../../backlog.md)

## Paquete

Seis correcciones pedidas por José (pulido de la tienda).

## Criterio de aceptación

- Sin `<script>` en el árbol de React y sin errores de consola; lo vencido no se ve al cargar.
- El foco del buscador se ve en el contenedor, no como recuadro sobre el campo.
- Slider sin botón de pausa, cada 4,5 s; frena con mouse, foco o dedo, y no avanza con «menos movimiento».
- «Elegí tu estilo» con el título vertical sobre la foto y sin texto debajo.
- «Perfumes» (más vendidos y catálogo): solo sellados y testers, ranking por esas ventas y foto del frasco solo.
- Separación normal entre secciones, también con la campaña vencida.

## Resolución

- `ScheduleGuard` pone el script de vigencias en `<head>` con `useServerInsertedHTML` (export y `next dev`).
- `Perfume.bottleImage`: 40 fotos de frasco solo (clave `bottle` de `config/covers.ts`); siete sellados o testers siguen con caja por no tener original.
- Sin foto del frasco solo: 70 de los 99 con decant; de los que además tienen fila de sellado o tester, Born in Roma Intense, Hayaati Black, Tropikalys Karma y Chrome Parfum.
- Entre secciones, un solo espacio (`.section:has(+ .section)`). Detalle en [DESIGN.md](../../../apps/storefront/DESIGN.md).
- Decisiones: [decisiones/WP-S19.md](../../decisiones/WP-S19.md). PR: [rama `feat/s19-correcciones`](https://github.com/josediaz33/joda/pulls?q=head%3Afeat%2Fs19-correcciones).
