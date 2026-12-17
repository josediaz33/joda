# WP-S04 — Contenido y textos de negocio

**Estado:** ☐ pendiente · **Bloque:** S · **Depende de:** S02 · **Nivel:** NORMAL · [Índice](../backlog.md)

## Paquete

Páginas de contenido y archivo de configuración con los textos de negocio.

## Criterio de aceptación

- Cómo funcionan los decants, envíos y pagos, cambios y devoluciones, contacto e Instagram.
- Los textos de negocio (políticas, zonas, costos de envío, datos bancarios, número de WhatsApp) viven en un archivo de configuración como `[COMPLETAR: José]`; no se inventa ninguno.
- **El build de producción falla si queda algún marcador.**

## Contexto del bloque

Todo el bloque S respeta [ADR-027](../adr/027-storefront-estatico-de-temporada.md): sitio 100 % estático, sin servidor, sin base de datos, sin pagos online y sin guardar datos de clientes. No toca migraciones, `apps/api`, `packages/db` ni `packages/domain`. El snapshot del v2 (clientes, costos, proveedores) **nunca** se commitea ni llega al sitio: cualquier costo, proveedor, cliente, stock exacto o campo interno en el build exportado es bloqueante.
