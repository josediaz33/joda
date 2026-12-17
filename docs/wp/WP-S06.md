# WP-S06 — Publicación y runbook

**Estado:** ☐ pendiente · **Bloque:** S · **Depende de:** S03–S05 · **Nivel:** NORMAL · [Índice](../backlog.md)

## Paquete

`pnpm storefront:publish` y runbook de publicación.

## Criterio de aceptación

- `pnpm storefront:publish`: genera el catálogo, hace el build y despliega.
- Debe construir con `NODE_ENV=production` y `STOREFRONT_ENFORCE_BUSINESS=1` (y `CATALOG_REQUIRED=1`): el build falla si queda un `[COMPLETAR: José]` en `config/business.ts` (WP-S04; checklist en `docs/runbooks/storefront-textos-de-negocio.md`).
- `docs/runbooks/publicar-tienda.md` para Windows, con dominio propio y HTTPS; elegir Cloudflare Pages o Vercel y dejarlo justificado.
- La cuenta de hosting y el dominio de José son la **única parada dura**: se deja todo listo y documentado.

- Heredado de WP-S05: la publicación exige además `SITE_URL=https://<dominio>` (sin ruta; el build corta si falta) y, después del build, corre `pnpm storefront:check-export` con `STOREFRONT_ENFORCE_BUSINESS=1` (modo publicación: además rechaza URL con host de relleno o `localhost` y cualquier rastro del catálogo de muestra; sin campos prohibidos, sin marcadores en metadata/JSON-LD/sitemap, `noindex` en el pedido). **Antes de publicar, medir `pnpm storefront:lighthouse --serve` con el catálogo real**: el inicio es la página con menos margen (~97 con el real, 90–99 según la carga de la máquina; su TBT es el costo de hidratar React). Con el dominio real, enviar `sitemap.xml` a Search Console. Detalle: [storefront-seo-rendimiento.md](../runbooks/storefront-seo-rendimiento.md).

## Contexto del bloque

Todo el bloque S respeta [ADR-027](../adr/027-storefront-temporada.md): sitio 100 % estático, sin servidor, sin base de datos, sin pagos online y sin guardar datos de clientes. No toca migraciones, `apps/api`, `packages/db` ni `packages/domain`. El snapshot del v2 (clientes, costos, proveedores) **nunca** se commitea ni llega al sitio: cualquier costo, proveedor, cliente, stock exacto o campo interno en el build exportado es bloqueante.
