# WP-E15b — Inicio: saldos por cuenta, movimientos de dinero y entregas

**Estado:** ☐ pendiente · **Bloque:** E · **Depende de:** E15, T06, C31 · **Nivel:** CRÍTICO · [Índice](../backlog.md)

## Paquete

Las filas del Dashboard del v2 que [WP-E15](cerrados/WP-E15.md) no pudo cubrir porque faltan los datos ([paridad](../paridad-v2.md)).

## Criterio de aceptación

- **Capital total y saldos por cuenta con su %**: completar `apps/admin/src/components/dashboard/AccountBalancesSlot.tsx`, que hoy no dibuja nada.
- **Últimos movimientos de dinero** (hoy el inicio muestra las últimas ventas).
- **Pedidos activos** del tablero de entregas (pendientes, en preparación) de [WP-C31](WP-C31.md).
- Cada bloque con su permiso de lectura y su procedimiento propio; el `vendedor` no ve saldos ni movimientos.
- Stock mínimo: hoy `min_stock_alert` solo se carga por la API. Si [WP-E22](WP-E22.md) no sumó el campo al formulario de variante, sumarlo.

## Preguntas abiertas

- Las de [WP-T06](cerrados/WP-T06.md) sobre el capital total (deudas, tarjetas, cuentas en dólares).
