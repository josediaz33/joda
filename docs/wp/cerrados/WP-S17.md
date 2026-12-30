# WP-S17 — Ofertas sin producto en el v2

**Estado:** ☑ hecho · **Bloque:** S · **Depende de:** S12 · **Nivel:** CRÍTICO (precios) · [Índice](../../backlog.md)

## Paquete

9 de las 32 ofertas de `apps/storefront/src/config/campaign.ts` tienen `target: null` (el producto no está cargado en el v2) y no se aplican. La campaña vence el 31/12/2026 23:59: pasada la fecha, este WP solo tiene sentido para la próxima campaña.

Claves: `odyssey-limoni`, `odyssey-pink-pop`, `212-vip-rose-elixir-tester`, `good-girl-blush-tester`, `acqua-di-gioia`, `set-acqua-di-gio`, `i-want-choo`, `jouri`, `rave-now-women`.

## Criterio de aceptación

- Cada oferta que José cargue en el v2 tiene su `target` exacto (slug, formato, tamaño) y `pnpm --filter @joda/storefront campaign-check` la lista como publicada.
- El «antes» es el precio de la lista (RN-CAT-08). Lo que siga sin cargar queda en `null`: no se adivina el destino.

## Contexto del bloque

Sale de [S12](WP-S12.md). Publicación: [runbook](../../runbooks/publicar-tienda.md).

## Resolución

- Resuelto por [S22](WP-S22.md): los 9 productos se cargan en `config/static-products.ts` con el «antes» de la lista y las 32 ofertas se aplican.
- Si José los carga en el v2 con el mismo nombre, se completan sin duplicar.

**PR:** [#202](https://github.com/josediaz33/joda/pull/202)
