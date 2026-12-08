# WP-M15 — Extraer a un módulo común los auxiliares de las pruebas…

**Estado:** ☑ hecho · **Bloque:** C · **Depende de:** C08d, E05b · [Índice](../../backlog.md)

## Paquete

Extraer a un módulo común los auxiliares de las pruebas de concurrencia

## Criterio de aceptación

Hallazgo de las revisiones cruzadas de #94 y #98. `waitUntilABackendIsBlockedOnALock` está copiado en las pruebas de `decant`, `catalog` e `inventory` (las tres cuentan cualquier backend en `Lock`, no solo los de `joda_api`, y difieren en el número de intentos), `withHeapPlansForApiRole` en las de `decant` y `catalog`, y `requestWaitsForLotLock` en las de `decant` e `inventory`, con una espera fija de 500 ms. El criterio: un módulo de pruebas compartido (acotado a `joda_api`), y que `requestWaitsForLotLock` use la espera por `pg_stat_activity`. Además, una prueba del `ORDER BY` de `lockLotsOfVariant` con el heap forzado: hoy el comentario pide no sacarlo y nada lo verifica. Las pruebas existentes pasan sin modificarse

## Resolución

**Resolución (M15, 2026-12-08, pruebas sin cambio de comportamiento).**

- `apps/api/src/db/testLocks.ts` reúne los auxiliares: `waitForBlockedBackends` (cuenta solo backends de `joda_api`, o una conexión por `pid`), `withHeapPlansForApiRole` y `requestWaitsForRowLock` (lote o variante), que ya no duerme 500 ms fijos: espera por `pg_stat_activity`.
- Se borraron las copias de `categoryTree`, `stockLocks`, `catalog`, `decant`, `inventory`, `market`, `receipts`, `reservations`, `sales`, `confirm`, `refund` y los dos bucles en línea de `sourcing` (que no fallaban si nunca había espera: ahora sí).
- Un solo sondeo (160 intentos de 25 ms, unos 4 s: menos que el límite de 5 s de vitest, para fallar con un mensaje claro) reemplaza los cinco distintos (de 2 a 10 s).
- La prueba del `ORDER BY` con el heap forzado ya existe: `lockLotsOfVariant` pasó a `lockVariantsThenLots` en C18b, y `stockLocks.integration.test.ts` › «los lotes se toman por id ascendente aunque estén guardados al revés» corre con `withHeapPlansForApiRole`.
- Los cuerpos de las pruebas no cambiaron: solo la llamada al auxiliar.

**PRs:** [#145](https://github.com/josediaz33/joda/pull/145)
