# WP-E08e — Alta de clientes en el admin

**Estado:** ☐ pendiente · **Bloque:** E · **Depende de:** E08c · [Índice](../backlog.md)

## Paquete

Dar de alta (y corregir) un cliente desde el admin, sin salir del pedido.

## Criterio de aceptación

Hallazgo de E08c. El pedido elige el cliente con un buscador (`sales.customer.search`), pero no hay forma de crear uno: ni por la API ni por la pantalla. Criterio: un procedimiento `sales.customer.create` (y su edición), con esquema `.strict()` propio, verificación de documento único por tenant y auditoría en la misma transacción; el permiso, a decidir con José (la opción más restrictiva es `sales.order:write`, el de quien arma el pedido). En `/ventas/nueva`, «Cliente nuevo» cuando la búsqueda no encuentra a nadie. Al cerrarlo, **el cliente de muestra del entorno local** («Ana Benítez (muestra)», hoy sembrado por SQL en `scripts/dev/lib/database.mjs`, `seedSampleCustomer`) pasa a crearse por la API, y `docs/runbooks/entorno-local.md` deja de listarlo entre lo sembrado por SQL. Nivel CRÍTICO (datos personales y permisos). Relacionado: WP-B25 (lectura de `customers` por permiso) y WP-G10 (identidad del cliente en el storefront).

**Paridad con el v2 ([matriz](../paridad-v2.md), compuerta de WP-F02):** la ficha completa, el historial y la etiqueta de envío son [WP-E19](WP-E19.md).
