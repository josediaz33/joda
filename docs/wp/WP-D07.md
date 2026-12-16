# WP-D07 — ETL: ventas históricas y saldo de caja

**Estado:** ☐ pendiente · **Bloque:** D · **Depende de:** D05 · [Índice](../backlog.md)

## Paquete

ETL: ventas históricas y saldo de caja

## Criterio de aceptación

Caja coincide con tolerancia cero

**Órdenes de fraccionamiento (WP-C13c, `0045`):** las órdenes de las ventas históricas se cargan con su línea y su pedido coherentes (la FK `(línea, pedido, tenant)` y el CHECK de `0045` aplican a los INSERT del ETL) y ya en su estado final: `done` y `cancelled` no cambian después (`trg_decant_wo_status_guard`). Una orden histórica `done` se carga junto con sus movimientos.

**Categorías del v2 (WP-T02, `0058`).** `MovementCategory` se mapea por código: `sale`, `restock`, `supplies`, `packaging`, `shipping`, `services`, `personal_withdrawal` y `personal_return` a su categoría de sistema; `other` a `other_income` o `other_expense` según el tipo del movimiento. Los saldos iniciales y ajustes del v2 (categoría `other`) se cargan como `opening_balance` y `adjustment`: la base les pone «Saldos y ajustes» sola. **No se reconocen por la descripción:** en un ajuste de saldo el v2 reemplaza «Ajuste de saldo» por la nota que escribió el usuario, así que un ajuste no se distingue de un `other` común por el texto; el ETL tiene que decidirlo con el dato que el v2 sí guarda y, si no alcanza, cargarlo como `other_income` u `other_expense` (más restrictivo) y listarlo para el contador. **Con `session_replication_role = replica` no corren los disparadores `BEFORE`** (ni `set_account_movement_category` ni `guard_account_movement`): el ETL tiene que escribir `category_id` en cada fila, del sentido del movimiento, o la carga falla en `account_movement_has_category`; y comprobar después que ningún movimiento de tipo saldo o ajuste lleve una categoría común. Las comisiones del v2 están en `services` y se cargan así (decisión provisional); `transfer` es de WP-T03. Cada movimiento cargado a mano con `category_id` tiene que ser del sentido de su `type` o la base lo rechaza.

**Cuentas y movimientos del v2 (WP-T01, `0057`).** `Account` va a `financial_accounts` (`digital_wallet` pasa a `wallet`; en guaraníes salvo que el dato diga otra cosa; con su cuenta contable por defecto) y `Movement` a `account_movements`, con `date` como `occurred_at`; las categorías y las transferencias dependen de T02 y T03. El efectivo del v2 va a la cuenta de caja en guaraníes, que solo se mueve con una sesión: se carga con una sesión de apertura (con nota y, si hay dólares, tipo de cambio). Solo la caja no admite negativos: las demás cuentas sí, así que su historial y su saldo de corte se cargan como están (un `opening_balance` puede ser una salida). Si el historial de la caja del v2 pasa por negativo, se carga el saldo a la fecha de corte. No cargar con `session_replication_role = replica` sin comprobar después `app.v_account_balance_drift` (cero filas) y que cada saldo coincida con el v2, tolerancia cero.

**Transferencias del v2 (WP-T03, `0059`).** Una transferencia del v2 se carga como un par de movimientos con el mismo `transfer_id` (`kind = transfer`, sin categoría), insertados en orden ascendente de `account_id`, con `occurred_at` la fecha del v2 (puede ser anterior; nunca futura) y `created_at` la de la carga; el disparador diferido rechaza una pata sola al `COMMIT`, así que el ETL carga cada par en su transacción. Las que mueven la caja no se importan como pata de caja (la sesión es de ahora): van como movimientos sin sesión de la cuenta que corresponda. Fecha y descripción editadas en el v2 se cargan con su valor final.
