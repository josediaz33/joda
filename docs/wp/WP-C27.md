# WP-C27 — inventory.lot.list: lotes de una variante, con estado y…

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C10 · [Índice](../backlog.md)

## Paquete

`inventory.lot.list`: lotes de una variante, con estado y saldo

## Criterio de aceptación

Lectura (`inventory.stock:read`) con filtros por variante y estado; salida `adminLotSchema` (admin: con costo, nunca público) y test de claves prohibidas. **Orden estable: `received_at` descendente, luego `id` descendente; el cursor (opaco, base64url como `inventory.serial.list`) lleva `received_at` e `id` del último ítem.** Hoy a un lote solo se llega por su id (`lot.history`) o desde las unidades serializadas, y el admin (WP-E06) no puede mostrar «los lotes de esta variante». Integración contra Postgres real: RLS (sin `stock:read`, 404), orden estable y cursor sin repetir ni saltar filas.
