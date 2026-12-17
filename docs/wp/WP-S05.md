# WP-S05 — SEO, rendimiento y CI

**Estado:** ☐ pendiente · **Bloque:** S · **Depende de:** S02 · **Nivel:** NORMAL · [Índice](../backlog.md)

## Paquete

SEO técnico, presupuesto de rendimiento y pruebas en CI.

## Criterio de aceptación

- Metadata y Open Graph por producto, JSON-LD `Product`/`Offer`, sitemap y robots, todo generado en el export estático.
- Lighthouse en CI: rendimiento de 90 o más en móvil y accesibilidad de 95 o más.
- axe en Playwright; humo en escritorio y en celular.
- Verifica que el build exportado no contenga ningún campo prohibido (costo, proveedor, cliente, stock exacto).
- Con el catálogo vacío (solo CI) el export genera `/perfumes/catalogo-vacio` y `/relojes/catalogo-vacio` (el export exige una ruta, WP-S02); el sitemap y la publicación no deben incluirlas (con `CATALOG_REQUIRED=1` no existen).

## Contexto del bloque

Todo el bloque S respeta [ADR-027](../adr/027-storefront-temporada.md): sitio 100 % estático, sin servidor, sin base de datos, sin pagos online y sin guardar datos de clientes. No toca migraciones, `apps/api`, `packages/db` ni `packages/domain`. El snapshot del v2 (clientes, costos, proveedores) **nunca** se commitea ni llega al sitio: cualquier costo, proveedor, cliente, stock exacto o campo interno en el build exportado es bloqueante.

## Notas heredadas de S00

- **Pulido pendiente de accesibilidad:** revisar contraste y objetivos táctiles de 44 px o más con axe y a mano. `DESIGN.md` (línea 190) **no** certifica accesibilidad.
