# WP-C17d — Canales de venta: escritura con permiso

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C17b · [Índice](../backlog.md)

## Paquete

Canales de venta: alta, edición y política de escritura con permiso (RF-MKT-08, P2)

## Criterio de aceptación

Surgido de WP-C17b. (1) `sales_channels` y `channel_listings` solo exigen tenant para escribir (0016 les dejó las permisivas base con `true`): cualquier personal del tenant podría desactivar `presencial` por SQL y frenar las ventas. Una migración las lleva a `market.channel:write` por comando (nunca `FOR ALL`), con la trampa de la lectura de `0030` (`INSERT … RETURNING` evalúa la política de lectura: hoy es solo tenant, así que no hay problema mientras no se la restrinja). Invariante por política. (2) `sales.channel.create` y `sales.channel.update` (activar/desactivar, renombrar) bajo `market.channel:write`, con auditoría; `code` inmutable (lo referencian pedidos). Un canal con pedidos no se borra: se desactiva. Carriles DB y API. Decisión pendiente de José: si `web` se activa por esta API o por el checkout del bloque G.
