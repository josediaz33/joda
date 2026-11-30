# WP-C21 — Módulo ventas: anulación por reversión

**Estado:** ☑ hecho · **Bloque:** C · **Depende de:** C19 · [Índice](../../backlog.md)

## Paquete

Módulo ventas: anulación por reversión

## Criterio de aceptación

RF-VTA-09; los movimientos originales quedan intactos

## Resolución (resumen)

**Resolución (C21, 2026-11-30, `0043_sale_reversal_link.sql`; invariantes 180 a 201, `db:test` en 201/201).** `sales.order.refund` (`sales.order:refund`, motivo obligatorio, `Idempotency-Key`) lleva un pedido cobrado a `refunded` en UNA transacción devolviendo el inventario por reversión (RN-VTA-03).

- **Ledger:** cada salida `sale` queda intacta y recibe un `return_in` espejo (mismo lote, unidad, línea y costo; cantidad opuesta) con una copia de sus capas, en una sentencia con CTE. La base impone el espejo campo por campo, las mismas capas al cierre (multiconjunto) y una sola reversión por salida con vínculo (`reverses_movement_id`, FK con tenant, índice único parcial, dos disparadores).
- **Bloqueo (RN-RES-07):** pedido, variantes y lotes ascendentes, probado con compuerta y con dos anulaciones cruzadas (la prueba determinista del orden entre variantes: WP-C21e). Doble anulación y anulaciones simultáneas: 409; misma clave, la respuesta guardada.
- **COGS:** línea y pedido quedan en cero y cierran entre sí; `v_balance_drift` en cero. Sin costos en respuesta, auditoría ni clave de idempotencia.
- **Reloj serializado (caso borde 14):** la unidad vuelve en `returned`, suelta de la línea; liberarla tras inspección es WP-C21d.
- **409 sin escribir:** orden de fraccionamiento no cancelada, pendiente, en curso o ejecutada (caso borde 13, WP-C21b); asientos, señas, cobros o documentos fiscales (WP-C21c); sellado ya abierto; unidad que ya no figura vendida; salida sin línea o COGS que no cierra (datos viejos o ETL).
- **Permisos:** el vendedor recibe 403 (mismo módulo); además `inventory.stock:read` y `accounting.journal:read`, cada uno probado por separado.
- **Decisiones provisionales:** cinco filas de C21 en `docs/decisiones-provisionales.md`.
- **Pruebas:** 30 de integración como `joda_api`, 22 invariantes de base nuevos (uno por campo del espejo y por forma de capa), contrato y permisos; mutaciones sobre cada guarda nueva, todas detectadas.

**PRs:** #125
