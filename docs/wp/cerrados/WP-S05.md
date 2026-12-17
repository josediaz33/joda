# WP-S05 — SEO, rendimiento y CI

**Estado:** ☑ hecho · **Bloque:** S · **Depende de:** S02 · **Nivel:** NORMAL · [Índice](../../backlog.md)

## Paquete

SEO técnico, presupuesto de rendimiento y pruebas en CI.

## Criterio de aceptación

- Metadata y Open Graph por producto, JSON-LD `Product`/`Offer`, sitemap y robots, todo generado en el export estático.
- Lighthouse en CI: rendimiento de 90 o más en móvil y accesibilidad de 95 o más.
- axe en Playwright; humo en escritorio y en celular.
- Verifica que el build exportado no contenga ningún campo prohibido (costo, proveedor, cliente, stock exacto).
- Con el catálogo vacío (solo CI) el export genera `/perfumes/catalogo-vacio` y `/relojes/catalogo-vacio` (el export exige una ruta, WP-S02); el sitemap y la publicación no deben incluirlas (con `CATALOG_REQUIRED=1` no existen).

## Contexto del bloque

Todo el bloque S respeta [ADR-027](../../adr/027-storefront-temporada.md): sitio 100 % estático, sin servidor, sin base de datos, sin pagos online y sin guardar datos de clientes. No toca migraciones, `apps/api`, `packages/db` ni `packages/domain`. El snapshot del v2 (clientes, costos, proveedores) **nunca** se commitea ni llega al sitio: cualquier costo, proveedor, cliente, stock exacto o campo interno en el build exportado es bloqueante.

## Resolución

- SEO en el export: metadata, canónica y Open Graph/Twitter (`es_PY`) por página; JSON-LD `Product`/`Offer` por ficha (`price` entero en PYG como string; «consultar» sin `availability`); `sitemap.xml` y `robots.txt` estáticos sin `/pedido` ni `catalogo-vacio`, que llevan `noindex`. `SITE_URL` lo exige la publicación.
- `pnpm storefront:check-export` audita `out/`: campos prohibidos, `[COMPLETAR]` en `<head>`/JSON-LD/sitemap/robots (corte de S04 extendido), sitemap, `noindex` y JSON-LD; también la lista blanca del índice del carrito y, en modo publicación, dominio real y ausencia del catálogo de muestra.
- Rendimiento: `/catalogo` de ~450 a ~210 KB de HTML (primeras 16 tarjetas, «Ver más», sin respaldo duplicado), foto LCP sin diferir, Zod fuera de `/pedido` (−400 KB de JS), sin saltos de layout en el pedido.
- Accesibilidad: axe en 390 y 1280 px sin violaciones serias (corregidos nombres accesibles de marca, bolsa y favoritos, y el orden de encabezados del pie).
- CI: job `storefront` (humo, axe, Lighthouse móvil ≥ 90 / ≥ 95) sobre un catálogo sintético de muestra; con el catálogo real se mide a mano. Guía: [storefront-seo-rendimiento.md](../../runbooks/storefront-seo-rendimiento.md). Decisiones: [decisiones/WP-S05.md](../../decisiones/WP-S05.md).

## Notas heredadas de S00

- **Pulido pendiente de accesibilidad:** revisar contraste y objetivos táctiles de 44 px o más con axe y a mano. `DESIGN.md` (línea 190) **no** certifica accesibilidad.
