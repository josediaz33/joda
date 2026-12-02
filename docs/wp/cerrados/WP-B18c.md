# WP-B18c — decant_work_orders exige permiso para crear y para…

**Estado:** ☑ hecho · **Bloque:** B · **Depende de:** B18 · [Índice](../../backlog.md)

## Paquete

`decant_work_orders` exige permiso para crear y para ejecutar una orden

## Criterio de aceptación

Hallazgo B7 de la revisión cruzada de #112 (WP-B18), **preexistente**: la tabla solo tiene `tenant_access` (`true`) y `tenant_isolation`, así que la base no exige `inventory.decant:plan` para crear una orden ni `inventory.decant:execute` para iniciarla o ejecutarla; cualquier staff del tenant la escribe por SQL (`decant_plan_lots.test.ts` lo usa: el vendedor pasa una orden a `done`). La API lo cierra en la capa 2 (`requirePermission`) y la capa 1 (RLS) no. **Criterio:** una política por comando, nunca `FOR ALL`: INSERT con `inventory.decant:plan` o `inventory.decant:execute`; UPDATE con `inventory.decant:execute` (la cancelación, con el permiso que decida C13c); sin DELETE; SELECT por tenant, o por `inventory.stock:read` si E07 lo decide; la trampa de la lectura (`INSERT ... RETURNING` y `UPDATE ... WHERE` evalúan la política de SELECT) probada con la forma de Prisma y con cada rol, y las pruebas de `decant_plan_lots.test.ts` que hoy usan al vendedor reescritas con el rol correcto. Si el mapeo cambia, lo confirma José. Antes del corte (bloque F)

## Resolución (resumen)

**Resolución (B18c, 2026-12-01, `0046_decant_work_orders_write_permissions.sql`; invariantes 223 a 231, `db:test` en 231/231; PR #131).** RN-FRA-01, RN-EST-03; `docs/security-spec.md` §3.1 y `docs/data-model.md` 4.16.

- **Políticas por comando** (se reemplaza `tenant_access`; `tenant_isolation` RESTRICTIVE intacta): INSERT con `inventory.decant:execute`, o con `plan` si la orden nace `pending` y sin ejecutor, fecha ni merma real; UPDATE con `execute` (todo) o con `plan` solo de `pending`/`in_progress` a `cancelled`; sin DELETE; SELECT por tenant y solo con la audiencia `staff` (decisión provisional, no `stock:read`: el vendedor planifica con `INSERT ... RETURNING`; era `true` y un `customer` leía las órdenes).
- **Endurece, no debilita:** hoy era `FOR ALL true`. Ningún camino de la API cambia de permiso (`plan`: plan; `start`/`execute`: execute; `cancel` y la cascada de cancelar una venta: plan).
- **Hallazgo propio:** `SELECT ... FOR UPDATE` solo bloquea lo que el UPDATE deja escribir. Sin esto la cascada de cancelar una venta leía cero órdenes para quien no tiene permiso y cancelaba la venta sin el 403, y para el vendedor perdía el 409 de una orden `done`; `lockNonCancelledOrdersOfSale` ahora lee por pedido y `findWorkOrderForUpdate` lee las terminales sin bloquear.
- **Pruebas:** `decant_plan_lots.test.ts` reescrito con el rol correcto (el vendedor ya no inicia ni ejecuta) y una matriz de los cuatro roles con la forma de Prisma; `decant.integration.test.ts` suma el vendedor cancelando órdenes `done`/`cancelled` (409) y la venta (200/409). Cinco mutaciones sobre las políticas (INSERT sin estado, CHECK sin `cancelled`, una `FOR ALL`, USING sin estado, 0045 sin FK ni CHECK), todas detectadas.
- **Fuera de alcance:** una política no limita qué columnas cambia un UPDATE (`plan` en una `pending` que cancela; `execute` sobre `waste_actual` de una `done`): **WP-B22** (un disparador que congele columnas); mientras tanto lo cubre la API y `trg_decant_wo_status_guard`; que `stock:read` gobierne la lectura de las órdenes lo decide E07.
