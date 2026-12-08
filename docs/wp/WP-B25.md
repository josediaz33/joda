# WP-B25 — Lectura de customers por permiso en la base

**Estado:** ☐ pendiente · **Bloque:** B · **Depende de:** E08c · [Índice](../backlog.md)

## Paquete

Política de lectura de `customers` (datos personales) por permiso, no solo por tenant.

## Criterio de aceptación

Hallazgo de E08c. `customers` tiene solo `tenant_access`: cualquier sesión del tenant la lee bajo RLS, y la única barrera es la capa 2 de la API (`sales.customer.search` y el nombre del cliente en `sales.order.*` exigen `sales.order:read`/`:write`; las señas, `accounting.deposit:*`). Migración nueva (CRÍTICO): una política de SELECT que exija alguno de esos permisos (o uno propio de clientes, a decidir con José junto con el módulo de clientes del bloque G, WP-G10), con sus invariantes en `invariants.sql` y la prueba de que el depósito no lee clientes desde la base. Ojo con los caminos que hoy leen `customers` sin esos permisos (la confirmación y la anulación de una venta no la leen; revisar el job de reservas y el ETL antes de cerrar).
