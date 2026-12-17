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

Todo el bloque S respeta [ADR-027](../adr/027-storefront-temporada.md): sitio 100 % estático, sin servidor, sin base de datos, sin pagos online y sin guardar datos de clientes. No toca migraciones, `apps/api`, `packages/db` ni `packages/domain`. El snapshot del v2 (clientes, costos, proveedores) **nunca** se commitea ni llega al sitio: cualquier costo, proveedor, cliente, stock exacto o campo interno en el build exportado es bloqueante.

## Notas heredadas de S00

- **Pulido pendiente de accesibilidad:** revisar contraste y objetivos táctiles de 44 px o más en cada pantalla (en S00 solo se corrigió `.shopping-guide a`). `DESIGN.md` (línea 190) **no** certifica accesibilidad: es la intención del prototipo, no un resultado medido.
- La disponibilidad pública se expone como **estado** (Disponible / Últimas unidades / Agotado), nunca como cantidad exacta (`.claude/rules/frontend.md`); el catálogo de S01 solo trae un booleano, así que las «Últimas unidades» exigen decidir el umbral sin publicar el stock.
- **Deuda para G01:** la fuente `/fonts/manrope-latin.woff2` es una ruta absoluta (no funciona bajo un `basePath`) y los componentes de catálogo son cliente (`"use client"`) con todo el catálogo serializado en el HTML; G01 los pasa a `next/font/local` y a componentes de servidor.
