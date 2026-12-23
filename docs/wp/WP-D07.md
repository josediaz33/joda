# WP-D07 — ETL: ventas históricas y saldo de caja

**Estado:** ☐ pendiente · **Bloque:** D · **Depende de:** D04, D05, D09 · [Índice](../backlog.md)

## Paquete

ETL: ventas históricas y saldo de caja

## Criterio de aceptación

Caja coincide con tolerancia cero

**Órdenes de fraccionamiento (WP-C13c, `0045`):** las órdenes de las ventas históricas se cargan con su línea y su pedido coherentes (la FK `(línea, pedido, tenant)` y el CHECK de `0045` aplican a los INSERT del ETL) y ya en su estado final: `done` y `cancelled` no cambian después (`trg_decant_wo_status_guard`). Una orden histórica `done` se carga junto con sus movimientos.

## Tesorería: qué migrar y cómo

Verificado contra `0057`–`0061` y el v2 (`src/db/types.ts` y las páginas que escriben `db.movements`). Reemplaza las notas sueltas de WP-T01 a T05.

### Qué hay en el v2

- `Account` (`cash`, `bank`, `digital_wallet`, `other`; solo PYG; `isActive`; `balance` guardado aparte) y `Movement` (`income`, `expense`, `transfer`; una fila por transferencia, con `toAccountId`). No hay tarjetas, deudas, dólares, sesiones de caja ni comprobantes.
- `LocalOrder.advancePayments` (señas, con `movementId` y `commission`), `PurchaseOrder.prepaidAmount` y los pagos al recibir (egresos `restock`).
- `balance` **puede no ser** la suma de sus movimientos: borrar un pedido con señas revierte la seña y no la comisión cuyo movimiento borra (`Logistica.tsx`), editar o borrar una venta mueve `totalAmount` y no el importe del movimiento (`Ventas.tsx`), y un saldo inicial negativo no crea movimiento (`Cuentas.tsx`).

### Mapeo

| v2                                  | Destino                                                                                 |
| ----------------------------------- | --------------------------------------------------------------------------------------- |
| `Account` `cash` (la del mostrador) | la caja en guaraníes del sistema (`is_cashbox`, ya creada por el seed)                  |
| otras `cash`                        | `financial_accounts` `cash` sin sesión, plan `1.1.01.001`                               |
| `bank` / `digital_wallet` / `other` | `bank` (`1.1.01.010`) / `wallet` (`1.1.01.030`) / `other` (`1.1.01.040`), en PYG        |
| `isActive = false`                  | se carga activa y se archiva al final (solo con saldo cero; archivada no admite filas)  |
| `income` / `expense`                | `account_movements` `regular`, `direction` `in` / `out`, con `category_id` por código   |
| saldo inicial                       | `opening_balance` (uno por cuenta)                                                      |
| ajuste de saldo                     | `adjustment`                                                                            |
| `transfer`                          | dos filas `transfer` con el mismo `transfer_id`, sin categoría                          |
| `date`, `description`               | `occurred_at`; `concept` (1 a 200 caracteres: recortar, y completar si está vacío)      |
| `amount`                            | `amount_minor` = `amount_pyg` (entero positivo), `fx_rate_to_pyg` = 1, `currency` `PYG` |

- **Categorías:** `sale`, `restock`, `supplies`, `packaging`, `shipping`, `services`, `personal_withdrawal` y `personal_return` a su categoría de sistema; `other` a `other_income` u `other_expense` según el tipo. La categoría es del sentido del movimiento. Las comisiones del v2 están en `services` y quedan así (decisión provisional T02). `deposit`, `deposit_refund` y `sale_refund` solo las escribe la base a partir de un cobro: en un movimiento suelto se rechazan.
- **Saldo inicial:** se reconoce con certeza (`income`, `other`, `createdAt` igual al de su cuenta, descripción «Saldo inicial: …»).
- **Ajustes:** con el texto por defecto «Ajuste de saldo — …» van a `adjustment`; si el usuario escribió una nota no se distinguen de un `other`, se cargan como `other_income`/`other_expense` y se listan para el contador. «Saldos y ajustes» la pone la base.
- **Fecha:** `date` es un día sin hora (D07 fija la hora en America/Asuncion). Un ingreso, egreso o transferencia no puede ser futuro. Lo editado en el v2 entra con su valor final.

### Condiciones de la carga

- Conexión con `BYPASSRLS` o superusuario. `created_by` es obligatorio en `account_movements` y `supplier_payments`: fijar `app.user_id` o escribirlo, con un usuario del tenant.
- **No usar `session_replication_role = replica` en tesorería.** No solo apaga los guardas: tampoco corren la proyección de saldos, la fila de saldo de una cuenta nueva, la categoría, los ajustes de la caja, los controles diferidos ni las claves foráneas.
- **Reloj (`JT001`, también para el ETL):** `created_at` a menos de 5 minutos de `clock_timestamp()` en los egresos e ingresos `regular` fuera de la caja, en `payments` con cuenta y sus movimientos, y en `supplier_payments` y el suyo. Ahí `created_at` es el momento de la carga y `occurred_at` la fecha histórica. Escribir `clock_timestamp()` explícito: el `now()` por defecto es el inicio de la transacción. No aplica a `opening_balance`, `adjustment`, transferencias ni movimientos de caja sueltos con sesión.
- El ledger y las cuentas no admiten `DELETE`: ensayar en una base descartable y usar `legacy_map` (D02) para no cargar dos veces.
- No se crean asientos (WP-H01).

### Caja

La caja solo se mueve con sesión, y `opening_balance` y `adjustment` no admiten sesión. Procedimiento, sin ninguna sesión real abierta:

1. Insertar una sesión histórica **abierta** (`opened_at` anterior al primer movimiento, `opened_by`, `opening_usd_minor` = 0). `opening_pyg` es el saldo inicial de la cuenta (o 0); si no es 0 exige `opening_note` y la base escribe el `cash_opening`.
2. Insertar sus movimientos `regular` en orden cronológico (ante empate, entradas primero), con `session_id` y `created_at` = `occurred_at` = la fecha histórica. Los ajustes de la caja van como `other_income`/`other_expense`.
3. Cerrarla: `closed_at`, `closed_by`, `expected_pyg` = `opening_pyg` + entradas − salidas, `counted_pyg` igual, y en dólares 0. La primera sesión real abre después con ese saldo.

La base rechaza la fila que deje la caja en negativo, aunque el saldo final sea positivo.

### Transferencias

Las dos patas en una transacción (`trg_account_transfer_complete` rechaza una sola al `COMMIT`), insertadas en orden ascendente de `account_id`, con igual `occurred_at`, `created_at`, `created_by` e importe. Fuera de la caja, `created_at` es la carga. Si una pata es de la caja, va dentro de la sesión histórica y **las dos** llevan `created_at` = `occurred_at` = la fecha del v2.

### Cobros, señas y pagos a proveedor

El dinero entra **una sola vez**: un movimiento ligado a un cobro o a un pago reemplaza al suelto del v2, no se le suma.

- **Cobro sin cuenta:** `payments` con `account_id` nulo, `captured`, comisión 0, y la plata como movimientos sueltos. Entra sin excepciones; la anulación de ese pedido queda bloqueada.
- **Cobro enlazado a la cuenta:** `payments` (antes que sus movimientos) con `account_id`, `fee_rate_bp` igual a la tasa configurada y `fee_pyg` = `app.round_pyg(importe × tasa / 10000)`; movimientos `collection` y `fee` con `payment_id`, sin categoría. Al `COMMIT` el importe es el total del pedido menos las señas aplicadas, uno por pedido (o el monto de su seña, con `customer_deposits` después del cobro). Las aplicaciones de señas se cargan antes del cobro del saldo. El efectivo no conserva su fecha (`JT001`). Tarjeta y QR, 3,3 % (QR = `card` con `provider = 'qr'`); `transfer` = `transfer_sipap`.
- **Señas de pedidos abiertos:** `customer_deposits` admite `payment_id` nulo: se carga el pasivo sin mover plata, que ya está en el historial (coordinar con WP-D09).
- **Pagos de órdenes de compra:** `supplier_payments` en la moneda de la orden con los cuatro campos, primero, y su movimiento con `supplier_payment_id` (la base pone `restock`); mismo `occurred_at`, `created_at`, `created_by` y `amount_pyg`. La orden está `approved`, `sent`, `partially_received` o `received`, y lo pagado no pasa de `app.po_due_minor` (cargar las recepciones antes). Sin esta fila la orden figura impaga y se podría pagar de nuevo. Una compra sin orden es un egreso `restock` suelto.

### Orden de carga

1. Tenant sembrado (plan de cuentas, categorías, caja), usuario autor, y los clientes, pedidos, órdenes de compra y recepciones que las filas de dinero referencian.
2. Cuentas.
3. Sesión histórica abierta.
4. Saldos iniciales, movimientos, transferencias, pagos a proveedor, señas y cobros, por fecha; lo de la caja, con la sesión abierta.
5. Cerrar la sesión y archivar las cuentas inactivas.
6. Reconciliar.

### Reconciliación (tolerancia cero)

- **Antes de cargar,** por cuenta del v2: `balance` contra la suma de sus movimientos (ingresos − egresos − transferencias salientes + entrantes). Toda diferencia va al informe (P1).
- **Después:** `app.account_balances.balance_minor` = `balance` del v2 en cada cuenta, y `app.v_account_balance_drift` sin filas (con un rol que ignora RLS).
- Cantidad de movimientos (las transferencias cuentan dos) y totales por cuenta, mes y categoría iguales a los del v2; cada `transfer_id` con sus dos patas; ningún movimiento del v2 sin destino o sin motivo en el informe.

### Preguntas abiertas (no decididas)

- **P1.** `balance` distinto de la suma de movimientos: ¿manda el saldo (con un movimiento de ajuste de migración) o el historial? Sin respuesta, la cuenta no reconcilia.
- **P2.** La caja pasa por negativo o termina en negativo: la base no lo admite. Para lo primero, propuesta de WP-T01: cargar solo el saldo de corte como fondo de apertura (se pierde el historial de la caja). Un saldo final negativo no tiene forma de cargarse en la caja.
- **P3.** ¿Cobros históricos enlazados o sin cuenta? Enlazar no conserva la fecha del efectivo; manda la comisión a `fees` (no a `services`, decisión T02); y rechaza una comisión distinta de la configurada (cobros con tarjeta sin comisión, redondeo), un vuelto desde otra cuenta o un importe que no sea el saldo del pedido.
- **P4.** Pagos a proveedor que la base rechaza: en efectivo con su fecha (solo entran con la fecha de la carga), a órdenes canceladas o por encima de lo que se debe (WP-T05 propuso cargar la diferencia como gasto `restock`). En órdenes en dólares, ¿qué cambio se guarda si `round_pyg(dólares × cambio)` no da los guaraníes del v2?
- **P5.** Seña de un pedido sin `customerId`: `customer_deposits` exige cliente. Y en el extracto, las señas del v2 figuran como «Venta», no como «Seña recibida».
- **P6.** Cuenta inactiva con saldo distinto de cero: no se puede archivar.
- **P7.** Importes con decimales (¿redondear cada uno y explicar el residuo?), cero o negativos: el ledger exige enteros positivos.
- **P8.** Filas anómalas: fecha futura; categoría contraria al tipo; `category = transfer` con `type` distinto (editar una transferencia en Contabilidad la puede dejar así); transferencia sin destino o a la misma cuenta.
- **P9.** ¿Cuál `cash` es la caja si hay varias? ¿Alguna `other` es en realidad una tarjeta o una deuda (en el nuevo, el signo se invierte)?
- **P10.** Anticipo (`prepaidAmount`) de una orden que sigue en borrador: el v2 ya sacó la plata de la cuenta y la base no admite pagar una orden sin aprobar. ¿Se aprueba antes de cargar, o entra como egreso `restock` suelto (la orden figura impaga y se podría pagar de nuevo)?
