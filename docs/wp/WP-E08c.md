# WP-E08c — Pedido: elegir cliente y unidad serializada

**Estado:** ☐ pendiente · **Bloque:** E · **Depende de:** E08 · [Índice](../backlog.md)

## Paquete

Selectores de cliente y de unidad serializada en el pedido del admin, y el humo de las señas

## Criterio de aceptación

Hallazgo de E08. Hoy el cliente de un pedido se pega como UUID (no existe el módulo de clientes ni un procedimiento que los liste) y el vendedor, que no tiene `inventory.stock:read`, pega también el identificador del reloj porque `inventory.serial.list` se lo niega. Criterio: (a) un procedimiento de lectura de clientes y un buscador en `/ventas/nueva`; (b) una lista de unidades `available` de una variante SIN costos ni lote para quien tiene `sales.order:write` (esquema propio del vendedor, `.strict()`), y el selector del pedido la usa; (c) la lista de pedidos y el detalle muestran el nombre del cliente; (d) el humo cubre registrar, aplicar y devolver una seña con un cliente de muestra. Cambia la API y quizá la base (clientes): nivel CRÍTICO si toca permisos o RLS.
