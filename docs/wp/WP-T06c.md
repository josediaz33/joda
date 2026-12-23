# WP-T06c — El vendedor ve el neto de la comisión al cobrar

**Estado:** ☐ pendiente · **Bloque:** T · **Depende de:** T06b · **Nivel:** CRÍTICO · [Índice](../backlog.md)

**Cuándo:** antes del corte; WP-T06b queda cerrado y este criterio pasa acá (confirmado por José, 2026-12-23).

## Paquete

[WP-T06b](cerrados/WP-T06b.md) pide el neto de la comisión a la vista al cobrar, pero `accounting.accounts.feeRates` exige `accounting.account:read`: quien vende solo ve que se descuenta. La base ya le entrega la tasa (`app.collection_fee_rate_bp`, 0060).

## Criterio de aceptación

- Quien cobra (`sales.order:write` o `accounting.deposit:write`) lee la tasa vigente de cada medio, y nada más (ni saldos ni comisiones de cobros hechos), por un procedimiento propio con su prueba de permisos.
- El diálogo de cobro, el de seña y la venta rápida muestran el neto.
