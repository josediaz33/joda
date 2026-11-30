# WP-C19 — Módulo ventas: confirmación con consumo, COGS y bloqueo…

**Estado:** ☑ hecho · **Bloque:** C · **Depende de:** C18b, C13, B11d, B18 · [Índice](../../backlog.md)

## Paquete

Módulo ventas: confirmación con consumo, COGS y bloqueo ordenado

## Criterio de aceptación

RF-VTA-05, RF-VTA-06; test de concurrencia sin interbloqueo. **Vender una variante serializada exige elegir la unidad** (RN-SER, RN-LOT-05 política `serial`, RN-VTA-04): una línea sin `serial_unit_id` sobre una variante `is_serialized` se rechaza, y una con `serial_unit_id` mueve exactamente una unidad y la pasa a `sold` vinculada a la línea (`serialized_units.sold_order_line_id`). Hoy nada exige que la unidad de un movimiento sea de la variante del movimiento (`inventory_movements.serial_unit_id` referencia la unidad, no su variante): hay que cerrarlo con el mismo patrón de FK compuesta al escribir ese movimiento **Desde 0037 (WP-B11f) el vendedor no lee el ledger ni las capas de costo:** registra el movimiento `sale` y sus capas **sin `RETURNING`** (SQL crudo y `currval(pg_get_serial_sequence('app.inventory_movements', 'id'))`, no un `create` de Prisma; `lastval()` dentro del INSERT de la capa devuelve la identidad de la capa, no la del movimiento). Como tampoco lee los lotes (`lots_read`), hay que decidir con qué sesión se elige la capa y se calcula el costo (H1 de C13). El costo que queda en `sale_orders.cogs_pyg` y `sale_order_lines.cogs_pyg` lo lee el vendedor: WP-B11g. **Crea las órdenes de fraccionamiento con `createPlannedWorkOrder(tx, session, input)`** (`modules/decant/service.ts`), en su transacción de confirmación. No valida el estado de la venta ni que tenga una línea de esa variante: es de C19. **El costo de un decant se asienta al ejecutar, no al confirmar la venta:** el ingreso se reconoce al cobrar; el costo, cuando el líquido sale del frasco, como evento propio (`decant.executed`). La línea de venta se completa con su costo en ese momento y, hasta entonces, los reportes de margen la muestran como costo pendiente. **Requisitos decididos por José (2026-10-07), detalle en la resolución de WP-C13:** (1) `plan` exige exactamente `inventory.decant:plan`, que reciben `vendedor` y `deposito` por seed; el vendedor planifica sin `inventory.stock:read`, con la función `SECURITY DEFINER` de WP-B18 (`app.list_decant_plan_lots(variante)`, ya en `0039`): una llamada por la variante de granel y una por componente del BOM; `plan` arma el `LotSnapshot` sin `unitCost` (la entrada de `planDecant` es un `Pick` sin costo; `variantType` y `uom` salen de la variante) y el vendedor no pasa `sourceLotId` (404 sin `inventory.stock:read`, como hoy); (2) `plan` solo acepta ventas `awaiting_payment` o `paid`, recibe la línea de venta (`saleOrderLineId`) y traduce a 409 la violación del índice único de WP-B18; la `Idempotency-Key` sigue opcional, para reintentos; (3) ni la respuesta de `plan` ni la lectura de la orden por el vendedor exponen costos (test de contrato); (4) el orden de bloqueo es el único del sistema (RN-RES-07): `product_variants` (`FOR UPDATE`) primero y los lotes después, ascendente de `lot_id` y en una sola sentencia, como C18b. **Desde 0039 (WP-B11e) una capa de costo exige el permiso del `movement_type` de su movimiento y que el movimiento lo haya creado la misma transacción:** C19 inserta el movimiento y sus capas en la transacción de confirmación, y **el movimiento no se inserta dentro de un `SAVEPOINT` ni de un bloque PL/pgSQL con `EXCEPTION`** (su `xmin` sería el de la subtransacción y la política rechazaría la capa con 42501, aun tras un `RELEASE`); un savepoint abierto después de insertarlo no afecta a sus capas. **Y desde WP-B18 el vendedor recibe 403 y no 404 en `inventory.decant.*`** (tiene `inventory.decant:plan`, del mismo módulo; `docs/api-conventions.md` §4.3) y, cuando C19 pase `plan` a exigir ese permiso, `plan` deja de dar 403 al vendedor (lo planifica); `start` y `execute` siguen en 403.

## Resolución (resumen)

**Resolución (C19, 2026-11-30, `0042_sale_confirmation.sql`; invariantes 171 a 179, `db:test` en 179/179).** RF-VTA-05 y RF-VTA-06. `sales.order.confirm` (`sales.order:write`, `Idempotency-Key`) pasa `awaiting_payment → paid` y, en UNA transacción, toma el pedido, las variantes de todas las líneas […]

- **H1 resuelto con una función `SECURITY DEFINER` (decisión provisional):** `list_sale_allocation_lots` da al vendedor, sin `inventory.stock:read`, los lotes con saldo y costo unitario, y los bloquea; el costo no sale en respuesta, error, auditoría ni idempotencia. FK compuesta de la unidad del movimiento (4.3). `plan` según los requisitos de José del 2026-10-07: `inventory.decant:plan`, `saleOrderLineId`, solo […]

**PRs:** #118

_Texto completo (2 nota(s)): `git show 0eb6316:docs/backlog.md`, líneas 1044–1047._

## Ver también

- La nota de [WP-E07](WP-E07.md) también menciona a este WP.
