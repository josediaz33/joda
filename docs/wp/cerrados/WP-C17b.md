# WP-C17b — Canales de venta del tenant

**Estado:** ☑ hecho · **Bloque:** C · **Depende de:** C17 · [Índice](../../backlog.md)

## Paquete

Canales de venta del tenant: sembrar `presencial` y poder listarlos

## Criterio de aceptación

Ningún WP crea filas de `sales_channels` (RF-MKT-08 es P2): sin un canal, `sales.order.create` (WP-C17) no puede crear un pedido en un tenant real, y el admin no tiene de dónde sacar el `channelId`. Hace falta (1) sembrar por tenant el canal `presencial` (y `web`), junto con el alta del tenant (`seed_roles` y compañía) o desde el ETL: carril DB; y (2) `sales.channel.list`, de solo lectura bajo `sales.order:read`: carril API. **MVP: antes de E08.**

## Resolución (C17b, 2026-11-30; PR #130)

- **Sin migración, sin RLS nueva, sin permiso nuevo.** Nivel NORMAL: el seed vive en `packages/db/seed/0001_seed_base.sql` como `seed_roles` y compañía.
- **`app.seed_sales_channels(tenant)`** (idempotente, `ON CONFLICT DO NOTHING`: no pisa un canal renombrado o desactivado): `presencial` activo y `web` **inactivo** (decisión provisional: el storefront no vende hasta el bloque G y `sales.order.create` rechaza un canal inactivo). Un tenant que ya existe lo recibe con `SELECT app.seed_sales_channels('<tenant>')` (guion de corte de F02). `pnpm dev:setup` la invoca; el fixture del humo ya no inserta el canal a mano.
- **`sales.channel.list`** (`apps/api/src/modules/sales/`): sin entrada ni paginación, `sales.order:read`, DTO `salesChannelSchema` (`id`, `code`, `name`, `stockPolicy`, `isActive`; sin `price_policy` ni tenant) en `packages/contracts/src/sales.ts`. Lista también los inactivos, por `code`.
- **Invariante 222** (`invariants.sql`, ahora 222): el alta deja `presencial` activo y `web` inactivo, y sembrar otra vez no duplica ni pisa. `channels.integration.test.ts`: aislamiento entre tenants, 403 sin permiso, un vendedor crea un pedido con el canal sembrado y `web` se rechaza, y no hay alta/edición por la API.
- **Fuera de alcance → WP-C17d:** alta y edición de canales con `market.channel:write` (RF-MKT-08, P2) y política de escritura de `sales_channels`/`channel_listings`, que hoy solo piden tenant (cualquier personal del tenant las escribe por SQL; la API no las expone).
