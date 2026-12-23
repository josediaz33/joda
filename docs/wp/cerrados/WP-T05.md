# WP-T05 — Egresos y pagos a proveedor

**Estado:** ☑ hecho · **Bloque:** T · **Depende de:** T01, T02, C14 · **Nivel:** CRÍTICO · [Índice](../../../backlog.md)

## Paquete

Registrar la plata que sale (y los ingresos que no vienen de una venta).

## Criterio de aceptación

- **Gasto** con cuenta, categoría, importe, fecha, descripción y **comprobante opcional**.
- **Pago a proveedor ligado a la orden de compra**, anticipos incluidos (el `prepaidAmount` del v2): desde la orden se ve cuánto se pagó y cuánto falta. Una orden en dólares pagada desde una cuenta en guaraníes guarda los cuatro campos de moneda.
- Retiro personal y devolución personal (tipos de [WP-T02](WP-T02.md)) y «otro ingreso» manual: el v2 los carga a mano y no se pierden.
- Todo se corrige con el movimiento inverso, nunca editando.
- `Idempotency-Key`, auditoría en la misma transacción, permisos de `owner`/`manager` en la base. El `vendedor` no registra egresos ni ve saldos.

## Piso funcional del v2 (dónde crea egresos)

- `Contabilidad.tsx`: ingreso o egreso manual con categoría, cuenta, descripción y fecha.
- `Proveedores.tsx`: pagar el total por adelantado (al crear la orden o después); al recibir, pagar solo el envío si ya había anticipo, o el total más el envío si no.
- `Inventario.tsx`: «Registrar pago de este lote» al ingresar stock (categoría reposición).
- `Decants.tsx`: compra de insumos que debita una cuenta (categoría insumos).
- `Logistica.tsx`: envío pagado por el negocio al entregar (categoría envíos); lo engancha [WP-C31](../WP-C31.md).
- `Utilidades.tsx`: retiro y devolución personal.

**Nota de WP-T02 (`0058`):** las categorías ya existen (`accounting.categories.list`) y el movimiento nuevo las pide por `categoryId`: la base rechaza un sentido que no coincide, una desactivada y una de otro tenant. Retiro y devolución personal se identifican por `system_code` (`personal_withdrawal`, `personal_return`), no por el nombre. Reposición (`restock`) es la del pago a proveedor.

## Preguntas abiertas

- Comprobante: ¿qué formatos y tamaño, y dónde se guarda (el almacenamiento de medios de WP-C09 es para imágenes de producto)? ¿Se puede adjuntar después?
- ¿Se admite pagar más que el total de la orden, o pagar una orden cancelada? ¿Qué pasa con el anticipo si la orden se cancela?
- ¿Anticipos parciales y varios pagos por orden? (el v2 paga el total de una vez)
- ¿Un pago a proveedor sin orden de compra es un gasto de categoría reposición?
- Un egreso en efectivo con la caja cerrada: ¿se rechaza, como el cobro?

**Nota de WP-T01 (`0057`):** Un egreso fuera de la caja es `kind = 'regular'` sin sesión: hoy ninguna política lo admite; hay que agregarla (y ajustar `guard_account_movement`) con el permiso que se decida para el encargado, que no tiene `accounting.account:write`.

**Nota de WP-T03 (`0059`):** la comisión de una transferencia bancaria no la carga la transferencia (decisión provisional T03): es un egreso aparte con la categoría «Comisiones». Un egreso nuevo es `kind = regular` con `transfer_id` nulo; si agregás una política de INSERT, que exija `transfer_id IS NULL` como `account_movements_insert_manage`, para no cubrir patas. Pagar a un proveedor desde una cuenta propia a otra (p. ej. a una tarjeta) es una transferencia (`accounting.transfers.create`), no un egreso. Un egreso en efectivo toma la sesión de caja antes que la cuenta: ese orden lo pone el servicio, no la base.

**Nota de WP-T04 (`0060`):** los movimientos de un cobro (`payment_id` no nulo) tienen su propia política de INSERT y no son de este WP: un egreso manual sigue siendo `kind = regular` con `payment_id` y `transfer_id` nulos (la política de la caja y `account_movements_insert_manage` los excluyen o los admiten por separado; no los mezcles). La comisión del medio de un cobro la escribe el cobro (`payment_component = fee`, categoría `fees`), no un egreso a mano: no la cargues dos veces. Hay tres categorías de sistema nuevas que escribe el cobro (`sale_refund` «Devolución de venta», `deposit` «Seña recibida» y `deposit_refund` «Devolución de seña»); `checkChosenCategory` hoy deja elegirlas a mano: decidir si T05 las oculta del selector. **Orden de bloqueo de un cobro:** el pedido o la seña, la sesión de caja, las variantes y los lotes, el cobro y, por último, las cuentas (en orden ascendente); un pago a proveedor en efectivo toma la sesión antes que las cuentas. El vendedor sigue sin escribir ni leer el ledger fuera de su cobro.

## Resolución (resumen)

**Resolución (T05, 2026-12-16, `0061_expenses_supplier_payments.sql`; invariantes 366 a 382, `db:test` en 382/382).** Reglas RN-TES-10 y RN-TES-11 en `docs/domain-rules.md`.

- **Base:** permiso nuevo `accounting.entry:write` (dueño y encargado). Un gasto o ingreso manual es un movimiento `regular` con categoría y `reference` (comprobante de texto), sin `transfer_id`, `payment_id` ni `supplier_payment_id`; política `account_movements_insert_entry` y guarda que comprueba el permiso antes de leer. `supplier_payments`: cada pago a una orden, en la moneda de la orden con los cuatro campos, solo se agrega (el inverso es otra fila, solo del dueño); la base exige orden del tenant en estado de pago, tope al saldo (`app.po_due_minor`), fecha no futura y toma la orden `FOR UPDATE`. Disparador diferido: cada pago tiene su movimiento. `app.supplier_order_balance()` da lo debido y lo pagado.
- **Dominio y API:** `accounting/entries.ts`; `accounting.entries.create`, `accounting.supplierPayments.{create,reverse,byOrder}`; el movimiento de un pago no se anula a mano (409), y un pago en efectivo se anula en la caja abierta de ahora aunque su sesión haya cerrado (sin caja abierta, 409). El cambio en dólares va de 1.000 a 1.000.000. Las categorías que escribe el cobro dejan de elegirse. Orden de bloqueo: sesión de caja, orden, cuenta.
- **Contratos:** `accountMovementSchema` suma `supplierPaymentId` y `reference` (la pantalla Caja parsea el movimiento de caja, no este; sin despliegue conjunto). `accounting.entry:write` es un código nuevo del enum de permisos: el admin tiene que conocerlo antes de que un rol lo tenga (guion de F02).
- **Preguntas abiertas:** resueltas como decisiones provisionales en `docs/decisiones/WP-T05.md` (comprobante de texto, sin pagar de más ni a una orden cancelada, varios pagos, caja cerrada rechaza).
- **Fuera de alcance, ya abierto:** adjunto real del comprobante ([T05b](../WP-T05b.md)), cancelar una orden con pagos ([T05c](../WP-T05c.md)), pantallas (T06), asientos del gasto y del pago (H01), ETL del v2 (D07).

**PRs:** #172
