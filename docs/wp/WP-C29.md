# WP-C29 — Replay de inventory.adjustment.create con…

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C10 · [Índice](../backlog.md)

## Paquete

Replay de `inventory.adjustment.create` con `Idempotency-Key`

## Criterio de aceptación

Hoy hay prueba de integración del replay para `lot.open`, `decant` y `media`, no para el ajuste. Con Postgres real: la misma clave y el mismo cuerpo devuelven el mismo movimiento sin insertar otro (un solo `adjustment` en el ledger); la misma clave con otro cuerpo da 409 `CONFLICT_IDEMPOTENCY_KEY_REUSE`; un ajuste que falla (saldo negativo) no quema la clave.
