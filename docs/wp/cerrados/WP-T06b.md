# WP-T06b — Cobros, señas y pagos a proveedor en el admin

**Estado:** ☑ hecho · **Bloque:** T · **Depende de:** T06 · **Nivel:** NORMAL · [Índice](../../backlog.md)

## Paquete

Las pantallas de tesorería que viven dentro de ventas y compras. La API ya existe (WP-T04 y WP-T05); [WP-T06](WP-T06.md) hizo cuentas, movimientos, categorías y Caja. Se suma a lo que hay: no se rediseña el layout ni el menú.

## Criterio de aceptación

**Cobro y seña** (contratos en `packages/contracts/src/collections.ts`):

- `SaleDetail` («Confirmar pago») y `DepositDialog` mandan `payment` **siempre**: cuenta (`accounting.accounts.options`, filtrada por medio; efectivo solo a la caja), medio (con QR como proveedor de tarjeta) y fecha, con el **neto de la comisión a la vista** (tarjeta y QR). No dependen de [WP-T04d](../WP-T04d.md), que va después. Con las señas aplicadas cubriendo todo el pedido no se manda `payment`.
- Las dos devoluciones (anular venta cobrada y devolver seña) piden la cuenta (`accountId`).
- Un pedido cobrado en efectivo no se anula con la caja cerrada (409 `CONFLICT_CASH_SESSION_CLOSED`): la pantalla lo dice y manda a abrir la caja.
- Los cobros en efectivo entran solos a la caja: ninguna pantalla los pide a mano (doble conteo).
- El vendedor elige la cuenta sin ver saldos ni extractos.
- **Comisiones por medio** (`accounting.accounts.feeRates` y `setFeeRate`): tarjeta 3,3 % por defecto, tope 10 %; la cambia solo el dueño (`accounting.account:write`).

**Pago a proveedor** (`accounting.supplierPayments.*`, contratos en `supplierPayments.ts`):

- La orden de compra muestra `byOrder`: debido, pagado, lo que falta y los pagos, cada uno con su vínculo y su anulación. Ofrece «Pagar» si `payable`.
- **«Aprobar y pagar»** en un solo flujo: la API solo paga una orden **aprobada** (desvío del v2, WP-T05); la pantalla aprueba y después paga, y si el pago falla la orden queda aprobada y lo dice.
- El importe es en la moneda de la orden, con tipo de cambio si es en dólares (también desde una cuenta en guaraníes). Una orden en guaraníes no se paga desde una cuenta en dólares.
- Desde la caja pide sesión abierta y no ofrece fecha; lo avisa.
- El comprobante (`reference`) se muestra como texto; solo es enlace si empieza con `http://` o `https://`, con `rel="noopener noreferrer"` (`referenceHref` de `components/treasury/treasuryView.ts`).
- Ocultar sin `accounting.entry:write`. **Anular es solo del dueño** (`accounting.account:write`). Anular un pago en efectivo pide caja abierta y `accounting.cashbox:write` (409 `CONFLICT_CASH_SESSION_CLOSED`); una cuenta archivada se reactiva antes (409 `CONFLICT_ACCOUNT_ARCHIVED`).
- Cada mutación manda `Idempotency-Key`.

**Del movimiento a su origen** (paridad con el v2: «desde el pedido se llega al movimiento de la seña»):

- Desde la seña y el cobro de un pedido se llega a su movimiento en el extracto, y desde el movimiento se salta al pedido o a la orden de compra. El extracto ya trae `paymentId` y `supplierPaymentId`, pero no el pedido ni la orden: hay que sumar esos identificadores al DTO del extracto (hoy solo dice «se corrige desde la venta» o «desde la orden de compra»). El DTO de la caja (`cashMovementSchema`) no trae ninguno.

**Comunes:** formularios con los esquemas de `packages/contracts`, montos y fechas de `packages/ui/format`, celular y escritorio sin scroll horizontal, humo de Playwright.

Si falta un procedimiento, permiso o migración, el WP pasa a CRÍTICO.

## Fuera de alcance

Cobro repartido, dólares y vuelto ([WP-T04c](../WP-T04c.md)); adjunto del comprobante ([WP-T05b](../WP-T05b.md)); cancelar una orden con pagos ([WP-T05c](../WP-T05c.md)); saldos en el inicio ([WP-E15b](../WP-E15b.md)).

## Piso funcional del v2

`Logistica.tsx` (`handleAddSeña`, `handleDeliveryPayment`) y `Proveedores.tsx` (pagar el total por adelantado; al recibir, el envío o el total más el envío).

## Resolución (resumen)

**Resolución (T06b, 2026-12-23, sin migraciones ni permisos nuevos).**

- **Admin:** cobro y seña con cuenta, medio (QR) y fecha; devoluciones con cuenta; pagos en la orden de compra («Pagar», «Aprobar y pagar», anular); comisiones en «Cuentas»; del pedido, la seña y el pago al extracto y de vuelta.
- **API/contratos:** el extracto suma `saleOrderId` y `purchaseOrderId` y filtra por pedido, seña u orden (solo lectura, `accounting.account:read`).
- **Criterio PENDIENTE:** «neto de la comisión a la vista» no se cumple para el vendedor (no lee la tasa): pasa a [WP-T06c](../WP-T06c.md), antes del corte, y T06b queda cerrado (confirmado por José, 2026-12-23).
- **Preguntas abiertas:** `docs/decisiones/WP-T06b.md`.

**PRs:** #184
