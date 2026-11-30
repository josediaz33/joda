# WP-B11e — movement_cost_allocations exige el permiso del…

**Estado:** ☑ hecho · **Bloque:** B · **Depende de:** B11d · [Índice](../../backlog.md)

## Paquete

`movement_cost_allocations` exige el permiso del movimiento al que pertenece

## Criterio de aceptación

**Resuelto en `0039_decant_plan_lots_and_cost_layer_permission.sql` (PR #112, 2026-10-23), junto con WP-B18.** La política de INSERT de las capas es `app.can_allocate_cost_to_movement(movement_id)`: el permiso del `movement_type` (el mapeo de B11d) **y** que el movimiento sea de la transacción de quien escribe la capa (`xmin`), lo que cierra el oráculo por igualdad. Invariantes 148 y 149; el comportamiento, por cada permiso y como `joda_api`, en `write_permissions.test.ts`. Detalle en «Resolución de WP-B18 y WP-B11e» y en `docs/security-spec.md` §3.1. Texto original del WP: las capas de cada salida (`movement_cost_allocations`) siguen con una única permisiva `tenant_access` `FOR ALL` con `true` (0014): hoy un vendedor registra capas de costo sin el permiso de la operación. La política de INSERT exige el mismo permiso que el `movement_type` del movimiento al que la capa pertenece (`movement_id`), con el mapeo de WP-B11d (`0034`): quien no puede insertar un `adjustment` no puede registrarle capas, y quien puede insertar un `sale` sí. Una política por comando, nunca `FOR ALL`; sin UPDATE ni DELETE (la tabla es append-only y `joda_api` ya no tiene esos privilegios, 0010); el SELECT sigue por tenant. Criterio: una prueba como `joda_api`, con la forma que emite Prisma, por cada permiso del mapeo (quién registra capas y quién no), y un invariante que verifique la política por texto, como el 114. El movimiento y sus capas se insertan en la misma transacción y el cuadre (`trg_cost_allocation_matches`) es una constraint diferida: la prueba tiene que respetarlo. **Desde 0037 (WP-B11f) la política de INSERT de las capas es `tenant_access_insert` (con `true`) y el SELECT del movimiento y de las capas exige `inventory.stock:read`:** una política de INSERT que consulte `inventory_movements` para saber el `movement_type` de `movement_id` corre bajo RLS, y el vendedor no ve el movimiento que acaba de insertar, así que su INSERT se rechazaría. Hay que resolverlo (por ejemplo, con una función de solo lectura `SECURITY DEFINER`, como `has_permission`) y probarlo con el vendedor. **Y B11e es el lugar de cerrar la prueba por igualdad:** el disparador de las capas ya no dice los montos a quien no lee el ledger, pero una capa sobre un movimiento ajeno sin capas pasa si su total es exacto; atarla a un movimiento que quien la escribe creó en la misma transacción lo cierra, e invierte la prueba «comportamiento conocido (WP-B11e)» de `write_permissions.test.ts`. **Va antes de WP-C19** (la venta con COGS escribe capas). Hallazgo de la revisión cruzada de B11d (2026-10-02); **decidido por José el 2026-10-02**

**PRs:** #112

## Ver también

- La nota de [WP-B18](WP-B18.md) también menciona a este WP.
