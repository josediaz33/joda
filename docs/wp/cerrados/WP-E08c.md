# WP-E08c — Pedido: elegir cliente y unidad serializada

**Estado:** ☑ hecho · **Bloque:** E · **Depende de:** E08 · [Índice](../../backlog.md)

## Paquete

Selectores de cliente y de unidad serializada en el pedido del admin, y el humo de las señas

## Criterio de aceptación

Hallazgo de E08. Hoy el cliente de un pedido se pega como UUID (no existe el módulo de clientes ni un procedimiento que los liste) y el vendedor, que no tiene `inventory.stock:read`, pega también el identificador del reloj porque `inventory.serial.list` se lo niega. Criterio: (a) un procedimiento de lectura de clientes y un buscador en `/ventas/nueva`; (b) una lista de unidades `available` de una variante SIN costos ni lote para quien tiene `sales.order:write` (esquema propio del vendedor, `.strict()`), y el selector del pedido la usa; (c) la lista de pedidos y el detalle muestran el nombre del cliente; (d) el humo cubre registrar, aplicar y devolver una seña con un cliente de muestra. Cambia la API y quizá la base (clientes): nivel CRÍTICO si toca permisos o RLS. (e) `SalesUndelivered.tsx` pide un pedido por cada venta de la lista (N+1, con `sales.order:read`): con el cliente en la lista de pedidos o un procedimiento que traiga los pedidos por ids, una sola consulta.

## Resolución (resumen)

**Resolución (E08c, 2026-12-08; PR [#152](https://github.com/josediaz33/joda/pull/152), sin migraciones).** RF-VTA-01, RN-VTA-04, RN-SEN.

- **(a) Cliente por buscador:** `sales.customer.search` (`sales.order:write`): activos del tenant, por nombre o documento, `ILIKE` con comodines escapados, hasta 20. Devuelve nombre y documento, sin correo ni teléfono. `CustomerPicker` en `/ventas/nueva`; ya no se pega un UUID.
- **(b) Reloj de una lista:** `sales.serial.available` (`sales.order:write`): las `available` de la variante sin reserva viva, paginadas por número de serie (el selector carga más páginas). Esquema propio sin lote ni costo; el selector lo usa para todos los roles (no `inventory.serial.list`).
- **(c) Nombre del cliente:** `customerName` en `saleOrderSchema` (solo `full_name` desde el repositorio); la lista, el detalle y «Cobradas sin entrega» lo muestran; un cliente sin nombre legible no se confunde con «Mostrador».
- **(d) Humo:** el vendedor arma un pedido con el cliente de muestra (sembrado por SQL hasta WP-E08e, «Ana Benítez (muestra)») y un Casio de la lista; el dueño registra, aplica y devuelve una seña sobre un pedido persistente de BR540 (un pedido con seña aplicada no se cancela ni se anula).
- **(e) Sin N+1:** `sales.order.list` acepta `ids` (hasta 200); «Cobradas sin entrega» trae sus pedidos en una consulta y avisa si pasa el tope.
- **Permisos:** sin `sales.order:*`, 404; con solo `sales.order:read`, 403 (§9.2). Contratos con prueba de claves prohibidas; 5 mutaciones sobre las guardas nuevas, las 5 detectadas.
- **Datos personales en el log:** la API registra la ruta de cada petición sin el query string (security-spec §9).
- **Decisiones:** `docs/decisiones/WP-E08c.md` (4). **WP nuevos:** B25 (lectura de `customers` por permiso en la base) y E08e (alta de clientes en el admin).
