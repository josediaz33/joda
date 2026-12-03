# WP-E08b — Inspección de relojes devueltos en el admin

**Estado:** ☐ pendiente · **Bloque:** E · **Depende de:** C21d, E08 · [Índice](../backlog.md)

## Paquete

La pantalla donde quien inspecciona ve las unidades `returned` y las libera a su destino con el motivo

## Criterio de aceptación

`inventory.serial.release` (WP-C21d) no tiene pantalla. **Criterio:** una lista de unidades `returned` (con su serie, el lote y el pedido anulado) y la acción de liberar a `available`, `quarantine`, `damaged` o `refurbished` con el motivo obligatorio, con `Idempotency-Key`, el 409 de cada rechazo explicado en español y sin mostrar costos. Hoy `inventory.serial.list` filtra por estado (`status: returned`) y exige uno de serie, lote o variante: la lista global pide un criterio nuevo del contrato.
