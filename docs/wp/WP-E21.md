# WP-E21 — Utilidades

**Estado:** ☐ pendiente · **Bloque:** E · **Depende de:** T06 · **Nivel:** CRÍTICO · [Índice](../backlog.md)

## Paquete

Cuánto se ganó, cómo se reparte y cuánto se retiró. La distribución por período requiere migración.

## Criterio de aceptación

Piso del v2 (`src/pages/Utilidades.tsx`, `UtilityDistribution`):

- Utilidad acumulada, del mes, distribuida y sin distribuir; margen promedio y ticket promedio.
- **Balance personal:** retirado, devuelto y saldo (categorías de [WP-T02](cerrados/WP-T02.md)), con su historial; se leen por `system_code` (`personal_withdrawal` y `personal_return`), no por nombre (el dueño puede renombrarlas), y se netean los inversos: un movimiento anulado lleva la categoría del original, así que el retiro anulado resta del retirado; retirar y devolver ([WP-T05](cerrados/WP-T05.md)).
- Evolución mensual (12 meses): ingresos, costos, ganancia, margen y cantidad; mejor mes.
- Calculadora de reparto (reposición, reinversión, personal; suman 100 %; por defecto 40/30/30) que descuenta la deuda personal de la parte personal.
- **Registrar una distribución** de un período y ver su historial con las ventas de ese período.
- Detalle de ventas por mes con ingreso, costo, ganancia y margen.
- Costo real desde `sale_cogs_entries` (`sales.cogs:read`): solo `owner` y `manager`.

## Preguntas abiertas

- ¿La utilidad es margen bruto, o descuenta comisiones, envíos, insumos y otros gastos? (el v2 descuenta comisión, insumos y envío por venta)
- ¿Dos distribuciones pueden solaparse? ¿Se puede anular una?
- ¿La utilidad de las ventas históricas del v2 se muestra con su costo del v2? ([WP-D09](WP-D09.md))

**Nota de WP-T04 (`0060`).** El dinero de una seña entra a la cuenta con las categorías `deposit` («Seña recibida») y `deposit_refund` («Devolución de seña»): **no es un ingreso de venta hasta aplicarse** (ADR-013, RN-SEN-01). Las utilidades y los reportes de ingresos por categoría no deben sumarlas en las ventas; se leen por `system_code`, no por nombre.
