# WP-B18c — decant_work_orders exige permiso para crear y para…

**Estado:** ☐ pendiente · **Bloque:** B · **Depende de:** B18 · [Índice](../backlog.md)

## Paquete

`decant_work_orders` exige permiso para crear y para ejecutar una orden

## Criterio de aceptación

Hallazgo B7 de la revisión cruzada de #112 (WP-B18), **preexistente**: la tabla solo tiene `tenant_access` (`true`) y `tenant_isolation`, así que la base no exige `inventory.decant:plan` para crear una orden ni `inventory.decant:execute` para iniciarla o ejecutarla; cualquier staff del tenant la escribe por SQL (`decant_plan_lots.test.ts` lo usa: el vendedor pasa una orden a `done`). La API lo cierra en la capa 2 (`requirePermission`) y la capa 1 (RLS) no. **Criterio:** una política por comando, nunca `FOR ALL`: INSERT con `inventory.decant:plan` o `inventory.decant:execute`; UPDATE con `inventory.decant:execute` (la cancelación, con el permiso que decida C13c); sin DELETE; SELECT por tenant, o por `inventory.stock:read` si E07 lo decide; la trampa de la lectura (`INSERT ... RETURNING` y `UPDATE ... WHERE` evalúan la política de SELECT) probada con la forma de Prisma y con cada rol, y las pruebas de `decant_plan_lots.test.ts` que hoy usan al vendedor reescritas con el rol correcto. Si el mapeo cambia, lo confirma José. Antes del corte (bloque F)
