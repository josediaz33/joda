# WP-E08b — Inspección de relojes devueltos en el admin

**Estado:** ☑ hecho · **Bloque:** E · **Depende de:** C21d, E08 · [Índice](../../backlog.md)

## Paquete

La pantalla donde quien inspecciona ve las unidades `returned` y las libera a su destino con el motivo

## Criterio de aceptación

`inventory.serial.release` (WP-C21d) no tiene pantalla. **Criterio:** una lista de unidades `returned` (con su serie, el lote y el pedido anulado) y la acción de liberar a `available`, `quarantine`, `damaged` o `refurbished` con el motivo obligatorio, con `Idempotency-Key`, el 409 de cada rechazo explicado en español y sin mostrar costos. Hoy `inventory.serial.list` filtra por estado (`status: returned`) y exige uno de serie, lote o variante: la lista global pide un criterio nuevo del contrato.

## Resolución

**Resolución (E08b, 2026-12-08, contrato de lectura, API y admin, sin migraciones).**

- Procedimiento propio `inventory.serial.returned` (no un criterio más de `inventory.serial.list`, que sigue exigiendo serie, lote o variante): la cola global de unidades `returned` del tenant, paginada con cursor, con serie, SKU y producto, lote (id y código) y el pedido anulado (id, código y fecha del `return_in` más reciente). Sin costos: el repositorio selecciona solo columnas sin costo.
- Permiso `inventory.stock:adjust`, el mismo de `inventory.serial.release` (decisión provisional en `docs/decisiones/WP-E08b.md`). Sin permisos nuevos, RLS ni migraciones.
- Admin: `/inventario/devueltos` («Devueltos» en el menú, con `inventory.stock:adjust`). Diálogo de inspección: destino y motivo obligatorios sin precarga, validados con `releaseSerializedUnitInput`; `Idempotency-Key` reutilizada al reintentar un envío incierto; cada 409 (`CONFLICT_SERIAL_UNIT_NOT_RETURNED`, `CONFLICT_SERIAL_LOT_NOT_AVAILABLE`) explicado en español y la cola se relee.
- Pruebas: contrato (claves, `.strict()`), integración de la API (cola, cursor, permisos 403/404, pedido anulado real con venta y anulación), pantalla y navegación del admin, y el humo `e2e/specs/inspeccion.spec.ts` (vende, anula por API y el depósito libera por pantalla).

**PRs:** [#151](https://github.com/josediaz33/joda/pull/151)
