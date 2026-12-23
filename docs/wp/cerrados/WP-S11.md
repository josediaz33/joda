# WP-S11 — Inicio según la maqueta

**Estado:** ☑ hecho · **Bloque:** S · **Depende de:** S10 · **Nivel:** NORMAL · [Índice](../../backlog.md)

## Paquete

Inicio con las secciones, el orden, los textos y las imágenes de la maqueta, sobre el diseño de la tienda actual (corrección de José: no se rediseña).

## Criterio de aceptación

- Slider de 3 con vigencia; la foto ocupa todo el hero con el texto encima.
- «Los más vendidos» por unidades del snapshot (solo sale el orden); sin contenido inventado.
- Cabecera, pie, tarjeta, catálogo, ficha y bolsa sin cambios; desde 360 px.

## Resolución

- `src/config/home.ts` (textos, imágenes, fechas); `campaign-slider`, `product-row`, `best-sellers` y `whatsapp-closing`; variantes nuevas al final de `globals.css`.
- `bestSellers` en el catálogo: listas de slugs; las cantidades no salen del generador. `pnpm --filter @joda/storefront home-images` arma las imágenes.
- Slider: la pausa va primero en el teclado; mouse, foco y dedo lo frenan por separado; lo vencido se oculta antes de hidratar.
- Secciones 05, 06 y 09 y enlaces «Combos» y «Navidad»: [S12](../WP-S12.md). Decisiones: [decisiones/WP-S11.md](../../decisiones/WP-S11.md). PR: [#192](https://github.com/josediaz33/joda/pull/192).
