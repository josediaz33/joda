# WP-S02 — Páginas: inicio, catálogo y ficha

**Estado:** ☐ pendiente · **Bloque:** S · **Depende de:** S01 · **Nivel:** NORMAL · [Índice](../backlog.md)

## Paquete

Páginas del storefront sobre el catálogo generado.

## Criterio de aceptación

- Inicio; catálogo con filtros (perfumes, decants, relojes, familia olfativa, marca, rango de precio, orden) y búsqueda sin acentos.
- Ficha `/perfumes/<slug>` y `/relojes/<slug>` con selector de formato y fotos; placeholder neutro cuando no hay foto real.
- Mobile-first de 360 px a escritorio, WCAG 2.1 AA, objetivos táctiles de 44 px o más.
- Estático: rutas generadas en el build, sin `searchParams` del servidor (hoy los filtros de la portada se leen en el cliente en `CatalogRoute`).
- Pulir cada pantalla con las skills de diseño disponibles.

## Contexto del bloque

Todo el bloque S respeta [ADR-027](../adr/027-storefront-estatico-de-temporada.md): sitio 100 % estático, sin servidor, sin base de datos, sin pagos online y sin guardar datos de clientes. No toca migraciones, `apps/api`, `packages/db` ni `packages/domain`. El snapshot del v2 (clientes, costos, proveedores) **nunca** se commitea ni llega al sitio: cualquier costo, proveedor, cliente, stock exacto o campo interno en el build exportado es bloqueante.
