# WP-S25 — Tarjetas, etiquetas y carga de fotos

**Estado:** ☑ hecho · **Bloque:** S · **Depende de:** S24 · **Nivel:** NORMAL · [Índice](../../backlog.md)

## Paquete

Tarjetas, etiquetas y carga de productos (`joda-images/03-maqueta/MEJORAS-UI.md` §3, §4 y §5.5), incluido lo que [S24](WP-S24.md) difirió.

## Criterio de aceptación

- Tarjetas separadas con borde en inicio, catálogo, ofertas, búsqueda, relacionados y combos; filas sin barra visible, con flechas.
- Decants: selector 3/5/10 ml que cambia precio y precio por ml.
- Una sola etiqueta sobre la foto; la oferta gana al puesto. Puestos #1 a #3 naranja con llama, #4 en adelante con borde, solo en «Los más vendidos».
- Oferta: porcentaje en rojo en la foto, precio anterior y «Ahorrás Gs. …» desde el precio real.
- Tarjeta sin «Disponible» ni familia; reloj: marca, modelo y precio.
- Carga de fotos según §5.5: silueta del mismo tamaño y fundido escalonado; no en prioritarias o visibles; caché directo; sin JavaScript se ven; reduced-motion.

## Resolución

- `product-badge.tsx`, `use-photo-reveal.ts` y `related-grid.tsx` nuevos; salen `product-tile.tsx` y `tile-price.tsx`.
- Pruebas: `product-cards.test.tsx` y `e2e/storefront/tarjetas.spec.ts`.
- El catálogo de muestra del CI suma un producto en oferta y el e2e de ficha vencida comprueba antes la oferta.
- Decisiones: [decisiones/WP-S25.md](../../decisiones/WP-S25.md).

**PR:** [#206](https://github.com/josediaz33/joda/pull/206)
