# WP-S22 — Productos cargados a mano y catálogo completo

**Estado:** ☑ hecho · **Bloque:** S · **Depende de:** S12 · **Nivel:** CRÍTICO (precios) · [Índice](../../backlog.md)

## Paquete

Sumar al catálogo del snapshot productos cargados a mano: las 32 ofertas de Navidad y los 114 decants (15 sin precio), sin duplicar fichas.

## Criterio de aceptación

- 32 ofertas visibles («antes»/«ahora» de la lista, «Disponible»; al vencer, el «antes») y 114 decants.
- Sin precio: «Consultar precio» y WhatsApp; fuera de bolsa, orden, filtro por precio y JSON-LD.
- Si el v2 ya trae el dato, gana el v2 (salvo el precio de las ofertas) y el comando avisa la línea que sobra.
- Campaña hasta el 01/01/2027 23:59.

## Resolución

- `config/static-products.ts` y `scripts/catalog/static.ts`; `pricePyg: null` = «Consultar precio».
- `storefront:catalog` informa visibles, líneas borrables, precios donde gana la lista, qué corregir en el v2 y posibles duplicados.
- Resultado: 114 decants (15 a consultar), 43 sellados, 16 testers, 25 relojes, 32/32 ofertas.
- Cierra [S14](WP-S14.md) y [S17](WP-S17.md). Fotos: S23. Decisiones: [decisiones/WP-S22.md](../../decisiones/WP-S22.md).

**PR:** [#202](https://github.com/josediaz33/joda/pull/202)
