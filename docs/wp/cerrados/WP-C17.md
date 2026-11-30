# WP-C17 — Módulo ventas: pedidos, líneas, totales, IVA

**Estado:** ☑ hecho · **Bloque:** C · **Depende de:** C02, A09 · [Índice](../../backlog.md)

## Paquete

Módulo ventas: pedidos, líneas, totales, IVA

## Criterio de aceptación

RF-VTA-01…03; total inconsistente rechazado. **Resuelto (2026-10-12):** ver «Resolución (C17)». La creación no registra `null → draft`, así que el borrador se borra; con una seña enganchada el DELETE da `23503` y la API responde `CONFLICT_ORDER_HAS_DEPOSIT`.

## Resolución (resumen)

**Resolución (C17, 2026-10-12).** RF-VTA-01…03: `sales.order.{list,byId,create,remove,transition}` (`apps/api/src/modules/sales/`), los contratos en `packages/contracts/src/sales.ts` y el armado del pedido en `packages/domain/src/sales/orderPricing.ts` (`priceSaleOrder`: subtotal, total y el IVA […]

- **El total lo calcula el servidor.** El cliente aporta variante, cantidad, descuento y, opcionalmente, el `totalPyg` que mostró en pantalla: si no coincide con el cálculo (`total = subtotal − descuento + envío`, RN-VTA-01) se rechaza con `VALIDATION_TOTAL_MISMATCH` y no se escribe nada. Un […]

_Texto completo (2 nota(s)): `git show 0eb6316:docs/backlog.md`, líneas 1012–1021._
