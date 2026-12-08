# WP-B25 — Lectura de customers por permiso en la base

**Estado:** ☐ pendiente · **Bloque:** B · **Depende de:** E08c · [Índice](../backlog.md)

## Paquete

Política de lectura de `customers` (datos personales) por permiso, no solo por tenant.

## Criterio de aceptación

Hallazgo de E08c. `customers` tiene solo `tenant_access`: cualquier sesión del tenant la lee bajo RLS, y la única barrera es la capa 2 de la API. Migración nueva (CRÍTICO): una política de SELECT que exija alguno de los permisos de quien hoy la lee por la API, o uno propio de clientes (a decidir con José junto con el alta de clientes, WP-E08e, y el módulo de clientes del bloque G, WP-G10), con sus invariantes en `invariants.sql` y la prueba de que el depósito no lee clientes desde la base.

**Caminos que leen `customers` y hay que revisar uno por uno** (desde E08c el pedido trae `customerName`: `ORDER_INCLUDE` de `apps/api/src/modules/sales/repository.ts` incluye `customers.full_name`):

- `sales.customer.search` (`sales.order:write`).
- Todo lo que devuelve el pedido con `findOrder`/`listOrders`: `sales.order.list` y `byId` (`sales.order:read`), `create`, `transition` y **`confirm`** (`sales.order:write`), y **`refund`** (`sales.order:refund`). Con una política más estrecha, Prisma devuelve la relación en `null` sin error: el pedido sale con `customerId` y `customerName: null`, y el admin lo muestra como «Cliente (sin datos visibles)», no como «Mostrador» (`customerText`, `apps/admin/src/components/sales/salesView.ts`). La prueba tiene que cubrir ese caso para cada rol sembrado.
- La validación del cliente al crear un pedido (`findCustomer`) y al registrar una seña (`depositRepository.findCustomer`): si quien crea no puede leer el cliente, hoy respondería «El cliente no está disponible».
- El job de reservas vencidas no lee `customers`; el ETL (bloque D) corre con su propia credencial: confirmarlo antes de cerrar.

**También:** la lectura de `serialized_units` sigue por tenant (lleva `lot_id`, y con él se llega al costo del lote). WP-C21h cierra solo sus escrituras; si se decide cerrar también el SELECT, que sea en este WP o en uno nuevo, sin romper `sales.serial.available` ni la venta del vendedor, que no lee lotes.
