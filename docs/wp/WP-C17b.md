# WP-C17b — Canales de venta del tenant

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C17 · [Índice](../backlog.md)

## Paquete

Canales de venta del tenant: sembrar `presencial` y poder listarlos

## Criterio de aceptación

Ningún WP crea filas de `sales_channels` (RF-MKT-08 es P2): sin un canal, `sales.order.create` (WP-C17) no puede crear un pedido en un tenant real, y el admin no tiene de dónde sacar el `channelId`. Hace falta (1) sembrar por tenant el canal `presencial` (y `web`), junto con el alta del tenant (`seed_roles` y compañía) o desde el ETL: carril DB; y (2) `sales.channel.list`, de solo lectura bajo `sales.order:read`: carril API. **MVP: antes de E08.**
