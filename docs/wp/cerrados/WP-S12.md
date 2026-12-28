# WP-S12 — Ofertas y combos

**Estado:** ☑ hecho · **Bloque:** S · **Depende de:** S11 · **Nivel:** CRÍTICO (precios) · [Índice](../../backlog.md)

## Paquete

Secciones 05 (oferta activa) y 06 (combos de decants) del inicio, sobre el diseño actual.

## Criterio de aceptación

- Las 32 ofertas en configuración, con vigencia hasta el 31/12/2026 23:59 y «Hasta X % OFF» calculado.
- Mismo precio en inicio, ficha, buscador, bolsa y WhatsApp; vuelve al de catálogo al vencer, también en una bolsa guardada.
- 8 combos (precios confirmados por José, `visible`) agregables a la bolsa y detallados en WhatsApp.

## Resolución

- `config/campaign.ts` y `config/combos.ts`; reglas en `lib/campaign/`; la oferta se aplica en un solo lugar (`withOffer`/`priceItem`) y la bolsa guarda el precio de catálogo.
- `pnpm --filter @joda/storefront campaign-check` lista qué ofertas y combos se publican y por qué no los demás.
- El generador acepta `sizeML` escrito como texto entero. Al terminar la campaña hay que republicar ([runbook](../../runbooks/publicar-tienda.md)).
- José confirmó el 28/12/2026 que el «antes» es el precio de la lista (RN-CAT-08).
- Pendiente: las 9 ofertas sin producto en el v2 ([S17](../WP-S17.md)) y la sección 09, Clientes e Instagram ([S16](../WP-S16.md)).
- Decisiones: [decisiones/WP-S12.md](../../decisiones/WP-S12.md). PR: [#193](https://github.com/josediaz33/joda/pull/193).
