# WP-B11f — La lectura de inventory_movements y de…

**Estado:** ☑ hecho · **Bloque:** B · **Depende de:** B11d · [Índice](../../backlog.md)

## Paquete

La lectura de `inventory_movements` y de `movement_cost_allocations` exige `inventory.stock:read`

## Criterio de aceptación

**Resuelto en `0037_read_permission_ledger_costs.sql` (PR #92, 2026-10-07).** Decisión de José: el vendedor no obtiene `inventory_movements.total_cost_pyg` por ninguna vía. Mismo mecanismo que `lots_read` y `po_lines_read`: el SELECT de `inventory_movements` **y** el de `movement_cost_allocations` exigen `inventory.stock:read` (RLS decide por fila, no por columna; las capas porque su suma es ese total). **La trampa de la lectura es real para el vendedor:** su `INSERT … RETURNING` recibe 42501, así que **C19 registra el movimiento `sale` y sus capas sin `RETURNING`**, con `currval(pg_get_serial_sequence('app.inventory_movements', 'id'))`. Se descartó admitir las filas `sale` en el SELECT porque son las que traen el costo. **Y se cerró una ruta que dejaba abierta el ledger cerrado:** el mensaje del disparador de las capas traía el costo del movimiento (`declarado=…`) y el vendedor lo leía en un movimiento ajeno. Invariantes 128 a 131. Detalle en «Resolución de WP-B11f» y en `docs/security-spec.md` §3.1

## Resolución (resumen)

**Resolución de WP-B11f (2026-10-07, en el PR #92, migración `0037_read_permission_ledger_costs.sql`).** Decisión de José: el vendedor no obtiene `inventory_movements.total_cost_pyg` por ninguna vía, ni por la API ni leyendo la base. Mismo mecanismo que lotes y líneas de OC, sin inventar otro.

- **Qué cambia.** `inventory_movements`: la `tenant_access_select` (`true`) pasa a `movements_read` (`inventory.stock:read`). `movement_cost_allocations`: la `tenant_access` `FOR ALL` pasa a `allocations_read` (`inventory.stock:read`) y `tenant_access_insert` (`true`, como estaba: el permiso del […]

**PRs:** #92

_Texto completo (2 nota(s)): `git show 0eb6316:docs/backlog.md`, líneas 512–522._
