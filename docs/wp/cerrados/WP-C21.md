# WP-C21 — Módulo ventas: anulación por reversión

**Estado:** ☑ hecho · **Bloque:** C · **Depende de:** C19 · [Índice](../../backlog.md)

## Paquete

Módulo ventas: anulación por reversión

## Criterio de aceptación

RF-VTA-09; los movimientos originales quedan intactos

## Resolución (resumen)

**Resolución (C21, 2026-11-30, `0043_sale_reversal_link.sql`; invariantes 180 a 189, `db:test` en 189/189).** `sales.order.refund` (`sales.order:refund`, motivo obligatorio, `Idempotency-Key`) lleva un pedido cobrado a `refunded` en UNA transacción devolviendo el inventario por reversión (RN-VTA-03).

- **Ledger:** cada salida `sale` queda intacta y recibe un `return_in` espejo (mismo lote, unidad, línea y costo; cantidad opuesta) con una copia de sus capas. Una sentencia con CTE. La base impone el espejo, las mismas capas al cierre y una sola reversión por salida (`inventory_movements.reverses_movement_id`, FK con tenant, índice único parcial, dos disparadores).
- **Bloqueo (RN-RES-07):** pedido, variantes y lotes ascendentes en una sentencia, probado con compuerta y con dos anulaciones cruzadas. Doble anulación y anulaciones simultáneas: 409 (`CONFLICT_INVALID_TRANSITION`); misma clave, la respuesta guardada.
- **COGS:** línea y pedido quedan en cero y siguen cerrando contra sus líneas; `v_balance_drift` en cero. Sin costos en respuesta, auditoría ni clave de idempotencia.
- **Reloj serializado:** la unidad vuelve a `available` y se suelta de la línea; solo si seguía `sold` en esa línea.
- **409 sin escribir:** orden de fraccionamiento sin cancelar (WP-C21b), asientos o señas aplicadas (WP-C21c), sellado ya abierto, unidad que ya no figura vendida.
- **Permisos:** el vendedor recibe 403 (mismo módulo); además `inventory.stock:read` y `accounting.journal:read` para leer lo que revierte.
- **Decisiones provisionales:** cinco filas de C21 en `docs/decisiones-provisionales.md`.
- **Pruebas:** 22 de integración como `joda_api`, 8 invariantes de base más la forma, contrato y mapeo de permisos; 5 mutaciones sobre las guardas nuevas, todas detectadas.

**PRs:** #125
