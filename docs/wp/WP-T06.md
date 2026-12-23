# WP-T06 — Tesorería en el admin

**Estado:** ☐ pendiente · **Bloque:** T · **Depende de:** T01 a T05 · **Nivel:** NORMAL · [Índice](../backlog.md)

## Paquete

Las pantallas de tesorería.

## Criterio de aceptación

- **Cuentas con su saldo**; alta (con saldo inicial), edición y archivo.
- **Extracto** de una cuenta filtrable por fechas y categoría.
- **Categorías** (WP-T02): alta (con su sentido), renombre y desactivación, solo para el dueño (`accounting.categories.*`); las del sistema se ven pero no se desactivan.
- **Selector de categoría en Caja** y en los formularios de gasto, retiro e ingreso: solo las activas del mismo sentido del movimiento, sin «Saldos y ajustes»; la tabla de Caja y el extracto muestran la categoría de cada movimiento.
- **Transferir**, **registrar gasto o retiro** (y devolución u otro ingreso) y **ajustar** (solo el dueño, con motivo).
- Responsivo: celular y escritorio, sin scroll horizontal de página.
- Las pantallas se suman a la configuración de navegación del Bloque UX (WP-E14); no se rediseña el layout ni el menú.
- Ocultas para quien no tiene permiso; el `vendedor` no ve saldos ni extractos.
- Montos y fechas desde `packages/ui/format`; formularios con los esquemas de `packages/contracts`; humo de Playwright.
- **«Aprobar y pagar»** en un solo flujo desde la orden de compra: la API solo admite pagar una orden **aprobada** (el v2 registraba el anticipo al crear la orden, en borrador: desvío de WP-T05), así que la pantalla aprueba y después paga, y si el pago falla la orden queda aprobada y lo dice.
- El comprobante (`reference`) se muestra **como texto**; solo es un **enlace** si empieza con `http://` o `https://` (nunca `javascript:` ni otro esquema), con `rel="noopener noreferrer"`.

Si al tomarlo falta en la base o en la API un procedimiento o un permiso (por ejemplo el ajuste solo para `owner`), el WP deja de ser NORMAL y pasa a CRÍTICO.

## Piso funcional del v2

- `Cuentas.tsx`: capital total, tarjetas por cuenta, historial por mes con ingresos, egresos y saldo.
- `Contabilidad.tsx` (en el v2 es el diario de movimientos, no contabilidad): todos los movimientos filtrados por mes, tipo (ingreso o egreso) y cuenta, con totales y balance neto.

**Nota de WP-T02 (`0058`):** el extracto ya se filtra por `categoryId` y cada movimiento trae `category` (id, nombre y código). La pantalla Caja sigue registrando sin categoría (la base pone «Otro ingreso» u «Otro egreso»): agregarle el selector de categoría (`accounting.categories.list`, solo las activas del mismo sentido, sin «Saldos y ajustes») y mostrarla en la tabla. La administración de categorías (alta, renombre, desactivar) es del dueño.

## Preguntas abiertas

- ¿El «capital total» resta las deudas y tarjetas? ¿Cómo suma las cuentas en dólares (con qué cotización)?
- ¿El diario de todas las cuentas es una pantalla aparte o el extracto con «todas las cuentas»?

**Nota de WP-T03 (`0059`):** las pantallas de transferir y anular llaman a `accounting.transfers.create`, `accounting.transfers.reverse` y `accounting.transfers.byId` (contratos en `packages/contracts/src/transfers.ts`). El permiso es `accounting.transfer:write` (dueño y encargado; ocultar el botón al resto, la API responde 404). El extracto trae `kind = transfer` y `transferId` en cada pata: mostrar «Transferencia a/desde <cuenta>» y ofrecer **Anular transferencia** (las dos patas juntas, motivo obligatorio), no «Anular movimiento» (409 `CONFLICT_TRANSFER_LEG`). Entre monedas pedir el importe de la cuenta en dólares y el tipo de cambio; con la caja, no ofrecer fecha. Errores: 409 `CONFLICT_CASH_SESSION_CLOSED`, 409 `CONFLICT_INSUFFICIENT_FUNDS` (la caja no queda negativa; las demás cuentas sí), 400 `VALIDATION_TRANSFER_DATE_IN_FUTURE`. La pantalla Caja ya muestra las patas de la caja como movimientos comunes (`cashMovementSchema` no cambió); `accountMovementSchema` es nuevo para el admin y lo parsean estas pantallas. La pata de la caja trae un concepto neutro («Transferencia enviada» o «recibida»), sin el nombre de la otra cuenta.

**Nota de WP-T04 (`0060`):** (1) la API suma `accounting.accounts.feeRates` (lectura, `account:read`) y `accounting.accounts.setFeeRate` (`account:write`, solo el dueño): la pantalla de comisiones por medio (tarjeta 3,3 % por defecto, tope 10 %); contratos en `packages/contracts/src/collections.ts`. (2) `sales.order.confirm`, `sales.deposit.create` aceptan `payment` (`accountId`, `method`, `provider` QR, `capturedAt`), y las dos devoluciones, `accountId`: las pantallas de pedido y de seña llaman con eso; el selector de cuenta es `accounting.accounts.options`, filtrado por medio (efectivo a la caja). La venta rápida ya lo pide (cambio mínimo de WP-T04). (3) `accountMovementSchema` y `cashMovementSchema` todavía no exponen `paymentId` ni `paymentComponent`: la pantalla que muestre «de qué cobro viene» los necesita (tocar los DTO). (4) Hay tres categorías nuevas (`sale_refund`, `deposit` y `deposit_refund`): las listas de categorías del admin se ensanchan (el admin anterior falla al leerlas). (7) **Criterio:** las pantallas de pedido (`SaleDetail`, «Confirmar pago») y de seña (`DepositDialog`) mandan `payment`, con el neto de la comisión a la vista y QR entre los medios; no dependen de WP-T04d, que va después. (8) La Caja ya dice que los cobros de ventas y señas en efectivo entran solos (texto de WP-T04); cuidar que ninguna pantalla nueva los pida a mano (doble conteo). (9) Un pedido cobrado en efectivo con la caja cerrada no se puede anular (409 `CONFLICT_CASH_SESSION_CLOSED`): la pantalla de anular lo dice y manda a abrir la caja. (5) `accounting.cashbox.current` y `byId` siguen sin paginar: [WP-T04b](WP-T04b.md). (6) Desplegar API y admin juntos.

**Nota de WP-T05 (`0061`):** la API suma `accounting.entries.create` (gasto, retiro o devolución personal, otro ingreso; devuelve el renglón del extracto), `accounting.supplierPayments.create`, `.reverse` y `.byOrder` (contratos en `packages/contracts/src/entries.ts` y `supplierPayments.ts`). (1) **Permiso nuevo `accounting.entry:write`** (dueño y encargado): ocultar los formularios de gasto, ingreso y pago sin él; el vendedor no los ve. **Anular un pago o un egreso es solo del dueño** (`accounting.account:write`): el encargado recibe 403, así que ocultar el botón. (2) El selector de categoría de un gasto ofrece solo las activas del sentido y **sin `balance`, `sale_refund`, `deposit` ni `deposit_refund`** (400 `VALIDATION_CATEGORY_RESERVED`); la categoría es obligatoria. (3) La pantalla de la orden de compra muestra `byOrder`: debido, pagado, lo que falta y los pagos (con el vínculo del pago y su anulación) y ofrece «Pagar» si `payable`; el importe es en la **moneda de la orden**, con tipo de cambio si es en dólares (también si se paga desde una cuenta en guaraníes: la cuenta baja el valor en guaraníes), y una orden en guaraníes no se paga desde una cuenta en dólares. (4) El comprobante es un texto opcional (`reference`, hasta 200); el archivo es [WP-T05b](WP-T05b.md). (5) Pagar o gastar desde la caja pide sesión abierta (409 `CONFLICT_CASH_SESSION_CLOSED`) y no admite otra fecha: la pantalla lo avisa y no ofrece fecha para la caja. (6) El movimiento de un pago a proveedor no se anula desde el extracto (409 `CONFLICT_SUPPLIER_PAYMENT_MOVEMENT`): el extracto manda a la orden. (7) `accountMovementSchema` suma `supplierPaymentId` y `reference`. (8) Cancelar una orden con pagos vigentes: [WP-T05c](WP-T05c.md). (9) El `Idempotency-Key` de cada mutación lo manda el cliente. (10) **Anular un pago hecho en efectivo** pide la caja abierta (el efectivo vuelve a la caja de hoy, aunque el pago sea de una sesión cerrada) y `accounting.cashbox:write`: sin caja abierta, 409 `CONFLICT_CASH_SESSION_CLOSED`; una cuenta archivada responde 409 `CONFLICT_ACCOUNT_ARCHIVED` (reactivala primero). Un **gasto** en efectivo de una sesión cerrada no se anula: la pantalla ofrece corregirlo con un «Otro ingreso». (11) El cambio de un pago o gasto en dólares va entre 1.000 y 1.000.000 (400 `VALIDATION_FX_RATE_OUT_OF_RANGE`).
