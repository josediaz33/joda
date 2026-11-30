# WP-M22 — El job E2E smoke no ejercita el camino «datos sin…

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** M18 · [Índice](../backlog.md)

## Paquete

El job `E2E smoke` no ejercita el camino «datos sin marca» de `dev:setup`

## Criterio de aceptación

Hallado en la ronda 2 de la revisión de #114. El job de CI corre `dev:setup` una sola vez sobre volúmenes nuevos, así que nada comprueba en un entorno real la guarda de `scripts/dev/lib/resetGuard.mjs`. Criterio: en el mismo job, una segunda corrida de `dev:setup` (con marca: no pregunta) y otra con una tabla ajena creada a mano y la marca borrada (sin terminal ni `--yes`: se niega y la tabla sigue ahí); más un test de cableado de que `setup.mjs` llama a `confirmDestructiveReset` antes de `db:reset` (hoy `resetSequence.test.mjs` prueba el orden con pasos inyectados, no que `setup.mjs` los use).
