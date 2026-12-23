# SEO, rendimiento y pruebas de la tienda de temporada

La tienda estática ([ADR-027](../adr/027-storefront-temporada.md)) se mide y se audita sobre su **export** (`apps/storefront/out/`), sin servidor, base ni Docker. WP-S05.

## Qué se genera en el export

- **Metadata por página**: título, descripción, URL canónica, Open Graph (`es_PY`) y Twitter (`lib/seo/metadata.ts`). Las URL absolutas salen de `SITE_URL`.
- **Fichas**: Open Graph con la foto real (la variante más grande) o el logo de marca, y JSON-LD `Product` con una `Offer` por formato: `price` en guaraníes como string entero, `priceCurrency: PYG`. «Disponible» es `InStock`, «Últimas unidades» `LimitedAvailability` y «Consultar disponibilidad» no lleva `availability` (no se afirma agotado ni preventa). Nunca costos ni cantidades (`lib/seo/product.ts`).
- **`sitemap.xml` y `robots.txt`** estáticos. El sitemap lista inicio, catálogo, las cuatro páginas de contenido y una ficha por producto; **no** `/pedido`, `/pedido/confirmacion` ni la ruta de relleno `catalogo-vacio` (que solo existe en el build sin catálogo y lleva `noindex`). El pedido y su confirmación llevan `noindex, nofollow`.

## `SITE_URL`

Variable de entorno del build: la dirección pública (`https://joda.com.py`, sin ruta). Sin ella el build normal y el de CI usan `https://sitio-sin-configurar.invalid` (no resuelve). La publicación (`STOREFRONT_ENFORCE_BUSINESS=1`) **corta si falta, si no es `https://` o si el dominio no es real** (`.invalid`, `.test`, `.example`, localhost, IP). Con esa variable `pnpm storefront:check-export` entra en modo publicación: también falla ante cualquier URL con host de relleno y ante rastros del catálogo de muestra (`muestra-`); y `SnapshotSource` exige el catálogo real. Se completa con el dominio real al publicar: [publicar-tienda.md](publicar-tienda.md) (WP-S06).

## Comandos

| Comando                              | Qué hace                                                                                                                                                           |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `pnpm storefront:check-export`       | Audita `out/`: sin campos prohibidos del v2, sin `[COMPLETAR]` en `<head>`/JSON-LD/sitemap/robots, sitemap coherente, `noindex` donde corresponde, JSON-LD válido. |
| `pnpm storefront:e2e`                | Playwright sobre el export, en 1280 px y 390 px: humo (inicio → catálogo → ficha → bolsa → pedido) y axe (0 violaciones serias o críticas, WCAG 2.1 AA).           |
| `pnpm storefront:lighthouse --serve` | Lighthouse móvil sobre inicio, catálogo, una ficha y `/pedido`: rendimiento ≥ 90 y accesibilidad ≥ 95 (mediana de `--runs`, con una corrida de calentamiento).     |
| `pnpm storefront:sample-catalog`     | Catálogo SINTÉTICO de muestra (solo CI y pruebas; ids `muestra-*`; no pisa un catálogo real sin `--force`; no se puede publicar con `CATALOG_REQUIRED=1`).         |

Con el catálogo real: `pnpm storefront:catalog`, `pnpm --filter @joda/storefront build` y después los tres primeros comandos.

## CI (job «Storefront»)

El CI no tiene el snapshot ni el catálogo real (nunca se versionan). El job audita primero el export con el catálogo vacío y después con el de muestra, corre `storefront:e2e` y Lighthouse (5 corridas) sobre la muestra. Los números con el catálogo real se miden a mano y quedan en el PR de cada cambio de rendimiento. El rendimiento de Lighthouse varía unos puntos entre corridas y máquinas: si un PR cae justo por debajo de 90, volver a correr antes de buscar una causa.

## Peso de `/catalogo`

El HTML pasó de ~450 KB a ~210 KB (de ~30 a ~20 KB comprimido): el catálogo ya no se manda dos veces (un respaldo más las props de la isla). La página trae las primeras 16 tarjetas y «Ver más productos»; el resto va como lista de enlaces en `<noscript>` y todas las fichas están en el sitemap. Los filtros viven en la URL (`components/location-search.tsx`).
