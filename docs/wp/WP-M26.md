# WP-M26 — Pruebas de findLotIdByCode y de la siembra del lote del…

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** E06 · [Índice](../backlog.md)

## Paquete

Pruebas de `findLotIdByCode` y de la siembra del lote del humo de inventario

## Criterio de aceptación

Con la base inyectada como en WP-M25: `findLotIdByCode` devuelve el id del lote por su código y `null` si no existe; `seedReceivedLots` es idempotente por `lot_code` con el granel `DEV-E2E-AVENTUS-GRANEL-01` (50 ml, un solo movimiento de recepción). Ampliar la prueba de M25 o un archivo hermano.
