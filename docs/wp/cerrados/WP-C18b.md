# WP-C18b — Módulo ventas: reservas, TTL, job de liberación,…

**Estado:** ☑ hecho · **Bloque:** C · **Depende de:** C18a, C17, A09, C13, B18 · [Índice](../../backlog.md)

## Paquete

Módulo ventas: reservas, TTL, job de liberación, reserva en pedidos y en el fraccionamiento

## Criterio de aceptación

**Resuelto en `0041_stock_reservations_runtime.sql` (PR #115, 2026-11-01).** Reserva en `transitionOrder`, TTL por tenant, job de liberación, orden de bloqueo único en todos los caminos, apertura de frasco y plan de decant que reservan, y `list_decant_plan_lots` que descuenta las reservas. Decisiones, pruebas y lo que queda abierto: «Resolución (C18b)», debajo de la tabla.

## Resolución (resumen)

**Resolución (C18b, 2026-11-01, PR #115, `0041_stock_reservations_runtime.sql`; invariantes 159 a 170, `db:test` en 170/170).** RF-VTA-04. Pasar a `awaiting_payment` reserva en la misma transacción (`reserveOrderLines`: por variante o por unidad serializada, todo o nada, TTL de RN-RES-02 por […]

- **Orden de bloqueo único (RN-RES-07)** en todos los caminos, con `lockVariantsThenLots` y `lockLotWithItsVariant` (`db/stockLocks.ts`; el modo, en `VARIANT_LOCK_MODE` y `LOT_LOCK_MODE`); la ejecución de un decant suma al mismo bloqueo las variantes de lo que la orden reservó. **Propuesta para que […]

**PRs:** #115

_Texto completo (2 nota(s)): `git show 0eb6316:docs/backlog.md`, líneas 1037–1042._

## Ver también

- La nota de [WP-C18](WP-C18.md) también menciona a este WP.
