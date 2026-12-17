# WP-G01 — Base del storefront: Next.js, tipografías autoalojadas,…

**Estado:** ☐ pendiente · **Bloque:** G · **Depende de:** F03, E03 (reutiliza S00) · [Índice](../backlog.md)

## Paquete

Base del storefront: Next.js, tipografías autoalojadas, lectura por vistas públicas con `joda_readonly`

## Criterio de aceptación

No accede a ninguna tabla base; `next/font/local` provee `--font-joda-display` y `--font-joda-body` con `display: swap`, dos familias como máximo y respaldo ajustado a métricas para la condensada: Android no tiene Arial Narrow y su reemplazo ancho provoca un salto de diseño. **No se publica sin WP-M03 resuelto:** el storefront es el primer endpoint público del proyecto, y sin límite de tasa general queda expuesto a Internet sin ninguna protección

## Reutiliza el storefront de temporada ([ADR-027](../adr/027-storefront-temporada.md))

Antes de este WP existe un storefront estático de temporada (bloque S: WP-S00 a WP-S07), con catálogo generado del snapshot del v2 y pedido por WhatsApp. G01 **parte de ahí**, no empieza de cero:

- **Se mantienen** las URLs (`/`, `/perfumes/<slug>`, `/relojes/<slug>`), los componentes y el diseño (`apps/storefront`, `packages/ui/src/styles/storefront-tokens.css`).
- **Cambia la fuente de datos:** `CatalogSource` (`apps/storefront/src/lib/catalog/source.ts`) pasa de `SnapshotSource` a `ApiSource`, que lee las vistas públicas con `joda_readonly`.
- **Disponibilidad como estado:** el catálogo de temporada emite `availability` (`available` / `low` / `consult`, ver `src/lib/catalog/types.ts`), no un booleano. Al pasar a `ApiSource`, `v_catalog_variants` debe exponer el mismo estado de tres valores (hoy `docs/data-model.md` lo define distinto; se alinea en G01, no en S01).
- **Cambia el pedido:** «Finalizar pedido» pasa de WhatsApp a checkout real (G-posteriores); el carrito local pasa a ser el del servidor.
- **Tipografías:** la familia aprobada del diseño es Manrope, autoalojada (una sola familia, `public/fonts/`); donde este criterio dice «display» y «body» de Barlow/IBM Plex rige lo ya implementado en S00, y `next/font/local` reemplaza el `@font-face` actual.
- **Deja de ser `output: "export"`** solo cuando haga falta ISR o rutas en runtime; hasta entonces el export estático se conserva.
