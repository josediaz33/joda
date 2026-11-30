# WP-M16 — Una prueba de market supera el tiempo límite de 5 s…

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** M15 · [Índice](../backlog.md)

## Paquete

Una prueba de `market` supera el tiempo límite de 5 s bajo carga

## Criterio de aceptación

Observado en las corridas de C08g (2 de 5 corridas completas de `apps/api`, con otras suites y otras sesiones usando Docker en la misma máquina): `market.integration.test.ts` › «RN-EST-01 · una orden que volvió de aprobación responde 409 y pide cancelarla al borrar» termina con `Test timed out in 5000ms` y pasa sola (13/13). Es larga (varios pasos contra Postgres real) y no tiene un límite propio. El criterio: darle un `testTimeout` explícito proporcional a lo que hace, o partirla, sin relajar el límite del resto; y que el CI no la vuelva a mostrar en rojo por carga
