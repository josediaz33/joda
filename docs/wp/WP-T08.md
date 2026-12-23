# WP-T08 — Ver y corregir el cobro de una venta

**Estado:** ☐ pendiente · **Bloque:** T · **Depende de:** T04, T06b · **Nivel:** CRÍTICO · [Índice](../backlog.md)

## Paquete

Dos filas de [paridad](../paridad-v2.md) que ningún WP cubría. El v2 (`Ventas.tsx`) muestra el medio de pago de cada venta y deja **editar fecha, medio y cuenta** (mueve el saldo y su movimiento). Aquí el pedido solo enlaza al movimiento en Tesorería (quien lee cuentas), el medio no se ve en ninguna pantalla y el movimiento de un cobro no se anula a mano: corregir un cobro mal cargado exige anular la venta y cargarla de nuevo, o una transferencia entre cuentas, que no cambia el medio ni la comisión.

## Criterio de aceptación

- El detalle de la venta muestra medio, cuenta, fecha y comisión del cobro, solo a quien tiene `accounting.account:read`.
- Corregir cuenta, medio o fecha **sin editar** el ledger: movimientos inversos y nuevos en la misma transacción, con motivo y auditoría; la comisión se recalcula en la base.
- En efectivo vale la regla de la caja (sesión abierta); el vendedor no corrige.

## Preguntas abiertas

- ¿Quién corrige (solo el dueño) y hasta cuándo (mientras no haya asiento ni documento fiscal)?
- ¿La fecha del efectivo de una caja ya cerrada se puede corregir?
