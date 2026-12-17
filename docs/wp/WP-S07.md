# WP-S07 — Pixel y GA4 apagados (opcional)

**Estado:** ☐ pendiente · **Bloque:** S · **Depende de:** S06 · **Nivel:** NORMAL · [Índice](../backlog.md)

## Paquete

Meta Pixel y GA4 apagados por defecto.

## Criterio de aceptación

- Se activan solo con una variable de entorno; sin ella no se carga ningún script de terceros.
- Evento al abrir WhatsApp. Opcional: no bloquea la salida a producción.

## Contexto del bloque

Todo el bloque S respeta [ADR-027](../adr/027-storefront-estatico-de-temporada.md): sitio 100 % estático, sin servidor, sin base de datos, sin pagos online y sin guardar datos de clientes. No toca migraciones, `apps/api`, `packages/db` ni `packages/domain`. El snapshot del v2 (clientes, costos, proveedores) **nunca** se commitea ni llega al sitio: cualquier costo, proveedor, cliente, stock exacto o campo interno en el build exportado es bloqueante.
