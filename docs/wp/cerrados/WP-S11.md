# WP-S11 — Inicio según la maqueta

**Estado:** ☑ hecho · **Bloque:** S · **Depende de:** S10 · **Nivel:** NORMAL · [Índice](../../backlog.md)

## Paquete

Inicio con las secciones, el orden, los títulos y la disposición de la maqueta.

## Criterio de aceptación

- Slider de 3 con vigencia; «Los más vendidos» por unidades del snapshot (solo sale el orden); sin contenido inventado.
- Una línea por fila de productos; barra fija de WhatsApp en móvil; desde 360 px.

## Resolución

- `src/config/home.ts` (textos, imágenes, fechas, enlaces) y `components/home/`; encabezado, pie y preguntas frecuentes de la maqueta.
- `bestSellers` en el catálogo: listas de slugs; las cantidades no salen del generador. `pnpm --filter @joda/storefront home-images` arma las imágenes.
- Las secciones 05 y 06 quedan para [S12](../WP-S12.md). Decisiones: [decisiones/WP-S11.md](../../decisiones/WP-S11.md). PR: [#191](https://github.com/josediaz33/joda/pull/191).
