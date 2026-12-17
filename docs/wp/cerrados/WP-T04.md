# WP-T04 — Cobros y señas a una cuenta

**Estado:** ☑ hecho · **Bloque:** T · **Depende de:** T01, T02, C19, C20 · **Nivel:** CRÍTICO · [Índice](../../../backlog.md)

## Paquete

Que todo cobro y toda seña dejen la plata en una cuenta. **Absorbe [WP-C22b](WP-C22b.md)** (al cerrar este WP, se cierran los dos).

## Criterio de aceptación

- Al cobrar y al recibir una seña se elige la **cuenta destino**, y el movimiento nace **en la misma transacción** que el cobro, con referencia a su origen.
- La **comisión del medio de pago** (tarjeta, QR) se registra como egreso de categoría comisiones: la cuenta queda con el neto.
- **Caja cerrada: el cobro en efectivo se rechaza** (decisión de José). Cobrar en efectivo con la caja abierta entra en el arqueo de la sesión, en su moneda, sin doble conteo con la entrada manual.
- Una devolución de dinero (seña devuelta, venta anulada) es un **egreso**; en efectivo, sale de la caja abierta.
- Idempotente (un reintento no duplica el movimiento) y con pruebas de concurrencia contra el cierre de la caja.
- **Permisos:** el `vendedor` elige la cuenta al cobrar, pero **no lee saldos ni extractos**, y su único camino de escritura es el movimiento que nace de su cobro, verificado en la base (RLS), no solo en la API. Hoy no tiene `accounting.cashbox:read` ni `:write`.
- **La venta rápida** (`/ventas/rapida`, WP-E16) también debe pedir la cuenta destino: hoy el medio de pago queda solo como nota del pedido (`apps/admin/src/components/sales/quickSale.ts`).

## Lo que hay hoy (verificado en `main`, 2026-12-10)

- `sales.order.confirm` no recibe monto ni medio de pago, y **nada de la API escribe `app.payments`**. `sales.deposit.create` tampoco registra un cobro.
- El enum `payment_method` no tiene QR: `card`, `transfer_sipap`, `cash`, `wallet`, `deposit_applied`, `other`.
- **`sales.order.refund` responde 409 `CONFLICT_REFUND_HAS_ACCOUNTING_EFFECTS` si el pedido tiene un cobro no fallido** (`modules/sales/repository.ts`). Al empezar a escribir cobros, anular dejaría de funcionar: este WP registra la devolución en la anulación. Asientos, señas aplicadas y documento fiscal siguen siendo de WP-C21c.
- `accounting.cashbox.current` y `byId` devuelven todos los movimientos de la sesión sin paginar: con cobros entrando solos, paginar o resumir.

## Piso funcional del v2

`src/pages/Logistica.tsx` (`handleAddSeña`, `handleDeliveryPayment`):

- Seña con monto, medio, cuenta, fecha y notas; cobro del saldo al entregar (puede ser cero si las señas cubren todo).
- Comisión de **3,3 %** (3 % + IVA) para tarjeta y QR, mostrando el neto que acredita la cuenta.
- **Vuelto desde otra cuenta:** el cliente entrega efectivo de más y el vuelto se transfiere (entrada por lo recibido y egreso del vuelto).
- Desde el pedido se llega al movimiento de la seña.

**Nota de WP-T02 (`0058`):** el cobro lleva la categoría `sale` y la comisión `fees`, y el movimiento de caja que no la indica cae en «Otro ingreso»: no confiar en el default, pasarla. El vendedor **no lee** `movement_categories`: la base tiene que resolver `sale` y `fees` por código (una función `SECURITY DEFINER` o el propio disparador), no el cliente por id. Una devolución de dinero es un egreso: categoría de sentido `out`.

## Preguntas abiertas

- ¿La tasa de comisión es configurable por medio y por cuenta, y quién la cambia? ¿Se redondea sobre cada cobro?
- ¿QR es un medio nuevo en `payment_method` o un `provider` de otro medio?
- ¿Se admite un cobro repartido en varios medios o cuentas? ¿Y en dólares?
- ¿El vuelto desde otra cuenta lo puede registrar el `vendedor`?
- ¿Qué cuentas ve el `vendedor` en el selector (todas las activas, o una lista permitida por medio)?
- ¿La fecha de un cobro puede ser anterior a hoy? (el v2 lo permite)

**Nota de WP-T01 (`0057`):** La base de WP-T01 es `account_movements` (no `cash_movements`, congelada). El vendedor necesita una política de INSERT estrecha (sin lectura: sin `RETURNING`) y que `guard_account_movement` la admita; hoy exige `cashbox:write` o `account:write`. El selector es `accounting.accounts.options`. Un cobro en efectivo lleva `session_id`; la base elige la cuenta de caja por la moneda.

**Nota de WP-T03 (`0059`):** `account_movements_insert_manage` ahora exige `transfer_id IS NULL`; el cobro del vendedor sigue siendo una política propia y estrecha (no se amplía lo que `joda_api` puede escribir). La categoría de un movimiento que no es transferencia sigue obligatoria (`account_movement_has_category` es `(transfer_id IS NULL) = (category_id IS NOT NULL)`). `kind = transfer` y `transfer_id` son solo de WP-T03: un cobro o una seña no los usa. La pata de la caja de una transferencia ya valida sesión abierta y `cashbox:write`; reusá ese guarda. El orden de bloqueo «la sesión de caja antes que las cuentas» lo pone el servicio, no la base (la base solo impone el orden ascendente entre cuentas de las patas de una transferencia): tu servicio toma la sesión primero, como `createTransfer`.

## Resolución (resumen)

**Resolución (T04, 2026-12-16, `0060_collections_to_accounts.sql`; invariantes 348 a 365, `db:test` en 365/365; absorbe WP-C22b).** Reglas RN-COB-01 a 09 en `docs/domain-rules.md`.

- **Base:** `payments` con cuenta destino y comisión (snapshot); `account_movements` con `payment_id` y `payment_component` (cobro, comisión, devolución); `collection_fee_rates`; categorías `sale_refund`, `deposit` y `deposit_refund` (la seña no es ingreso de venta). Al `COMMIT` la base exige que el cobro tenga su entrada y sea de un pedido cobrable por lo que falta o de una seña. `payments` ya no se lee ni se actualiza por tenant: se lee con `account:read` y `joda_api` no actualiza ni borra cobros.
- **Vendedor:** política de INSERT angosta sin lectura; el guarda ata el movimiento al cobro de su tenant y la categoría la pone la base. Sin permisos nuevos ni más alcance para `joda_api`. **El movimiento del cobro nace solo cuando llega `payment`:** sin él se confirma o se recibe la seña como antes y no se mueve dinero (WP-T04d lo vuelve obligatorio).
- **Dominio y API:** `accounting/collections.ts`; `sales.order.confirm` y `sales.deposit.create` aceptan `payment`; `sales.order.refund` y la devolución de seña sacan el dinero de una cuenta; `accounting.accounts.feeRates` y `setFeeRate`. Caja cerrada rechaza el efectivo (decisión de José); orden de bloqueo: la sesión primero.
- **Venta rápida:** pide la cuenta (cambio mínimo, sin tocar el layout).
- **Preguntas abiertas:** resueltas como decisiones provisionales en `docs/decisiones/WP-T04.md` (3,3 % configurable por el dueño, QR = tarjeta con proveedor, un cobro por pedido, fecha anterior sí).
- **Fuera de alcance, ya abierto:** paginar la caja ([T04b](../WP-T04b.md)), cobro repartido, USD y vuelto ([T04c](../WP-T04c.md)), `payment` obligatorio ([T04d](../WP-T04d.md)), pantallas (T06), asientos (H01), ETL (D07).

**PRs:** #171
