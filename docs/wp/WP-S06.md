# WP-S06 — Publicación y runbook

**Estado:** ☐ pendiente · **Bloque:** S · **Depende de:** S03–S05 · **Nivel:** NORMAL · [Índice](../backlog.md)

## Paquete

`pnpm storefront:publish` y runbook de publicación.

## Criterio de aceptación

- `pnpm storefront:publish`: genera el catálogo, hace el build y despliega.
- `docs/runbooks/publicar-tienda.md` para Windows, con dominio propio y HTTPS; elegir Cloudflare Pages o Vercel y dejarlo justificado.
- La cuenta de hosting y el dominio de José son la **única parada dura**: se deja todo listo y documentado.

## Contexto del bloque

Todo el bloque S respeta [ADR-027](../adr/027-storefront-estatico-de-temporada.md): sitio 100 % estático, sin servidor, sin base de datos, sin pagos online y sin guardar datos de clientes. No toca migraciones, `apps/api`, `packages/db` ni `packages/domain`. El snapshot del v2 (clientes, costos, proveedores) **nunca** se commitea ni llega al sitio: cualquier costo, proveedor, cliente, stock exacto o campo interno en el build exportado es bloqueante.
