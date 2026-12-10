# WP-C21d — Liberar una unidad serializada devuelta tras inspección

**Estado:** ☑ hecho · **Bloque:** C · **Depende de:** C21 · [Índice](../../backlog.md)

## Paquete

Procedimiento para pasar una unidad serializada de `returned` a `available` (o a otro destino) después de la inspección; y devolución a un lote que no se vende

## Criterio de aceptación

Anular una venta deja el reloj en `returned` (caso borde 14); `inventory.serial.release` lo pasa a `available`, `quarantine`, `damaged` o `refurbished` con motivo y auditoría, respetando RN-RES-07. Pregunta 1 (¿suma al disponible?) y pregunta 2 (¿una devolución a un lote que no se vende?) resueltas.

## Resolución (resumen)

**Resolución (C21d, 2026-12-02, `0049_serial_unit_returned_inspection.sql`; invariantes 243 a 247, `db:test` en 247/247).** Regla CONFIRMADA por José: una unidad `returned` NO suma al disponible hasta que la inspección la libera (RN-SER-05; baja B-4 del Bloque 1b).

- **Disponible:** `v_stock_available` y `v_catalog_variants` descuentan las unidades con lote que no se pueden vender (`returned`, `quarantine`, `damaged`, `refurbished`); `v_stock_available` gana `held`, que también expone `inventory.stock.available`. `on_hand` y `v_balance_drift` no cambian.
- **Inspección:** `inventory.serial.release` (`inventory.stock:adjust`, provisional) con destino y motivo obligatorio (Zod `.strict()`), `Idempotency-Key`, auditoría `inventory.serial.release` (antes, después, motivo). Solo una `returned` (409 `CONFLICT_SERIAL_UNIT_NOT_RETURNED`); a `available` exige el lote `available` (409 `CONFLICT_SERIAL_LOT_NOT_AVAILABLE`). Regla pura en `planSerializedUnitRelease` (dominio).
- **Bloqueo (RN-RES-07):** variante, lote y la fila de la unidad (`FOR UPDATE`), y recién entonces se relee el estado: dos inspectores a la vez, gana uno y el otro 409. Probado con compuertas sobre la variante y el lote.
- **Base:** `trg_serial_unit_status_transition` (`returned` se entra desde `sold` y se sale a los cuatro destinos) y `trg_movement_reversal_lot_returnable` (una devolución que revierte una salida no entra a un lote en `quarantine`, `damaged` o `depleted`; la API da el mismo 409 `CONFLICT_REFUND_LOT_NOT_RETURNABLE`).
- **Sin ledger:** cambia el estado de la unidad, no se escribe movimiento ni capa de costo. Dar de baja la dañada: WP-C21f.
- **Pruebas:** integración de la inspección como `joda_api` (cada destino, 409, carrera, orden de bloqueo variante-lote-unidad con sondas `NOWAIT`, 403/404, otro tenant, idempotencia), de la anulación y la venta (incluida la reventa de punta a punta y la inspección concurrente con otra anulación), dominio, contrato y 5 invariantes (243 a 247).
- **Decisiones provisionales:** siete filas de C21d en `docs/decisiones/WP-C21d.md`. Qué estados descuentan del disponible lo confirmó José el 2026-12-08 (RN-SER-05, #148), salvo la exclusión de `reserved`, pendiente de que la valide. **Fuera de alcance:** C21f (baja de la dañada), C21g (salida de los destinos), C21h (política por comando de `serialized_units`), C21i (disponible sin lotes que no se venden), E08b (pantalla).

**PRs:** #138
