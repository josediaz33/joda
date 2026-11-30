# WP-M15 — Extraer a un módulo común los auxiliares de las pruebas…

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C08d, E05b · [Índice](../backlog.md)

## Paquete

Extraer a un módulo común los auxiliares de las pruebas de concurrencia

## Criterio de aceptación

Hallazgo de las revisiones cruzadas de #94 y #98. `waitUntilABackendIsBlockedOnALock` está copiado en las pruebas de `decant`, `catalog` e `inventory` (las tres cuentan cualquier backend en `Lock`, no solo los de `joda_api`, y difieren en el número de intentos), `withHeapPlansForApiRole` en las de `decant` y `catalog`, y `requestWaitsForLotLock` en las de `decant` e `inventory`, con una espera fija de 500 ms. El criterio: un módulo de pruebas compartido (acotado a `joda_api`), y que `requestWaitsForLotLock` use la espera por `pg_stat_activity`. Además, una prueba del `ORDER BY` de `lockLotsOfVariant` con el heap forzado: hoy el comentario pide no sacarlo y nada lo verifica. Las pruebas existentes pasan sin modificarse
