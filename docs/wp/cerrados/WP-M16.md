# WP-M16 — Una prueba de market supera el tiempo límite de 5 s…

**Estado:** ☑ hecho · **Bloque:** C · **Depende de:** M15 · [Índice](../../backlog.md)

## Paquete

Una prueba de `market` supera el tiempo límite de 5 s bajo carga

## Criterio de aceptación

Observado en las corridas de C08g (2 de 5 corridas completas de `apps/api`, con otras suites y otras sesiones usando Docker en la misma máquina): `market.integration.test.ts` › «RN-EST-01 · una orden que volvió de aprobación responde 409 y pide cancelarla al borrar» termina con `Test timed out in 5000ms` y pasa sola (13/13). Es larga (varios pasos contra Postgres real) y no tiene un límite propio. El criterio: darle un `testTimeout` explícito proporcional a lo que hace, o partirla, sin relajar el límite del resto; y que el CI no la vuelva a mostrar en rojo por carga

## Resolución

**Resolución (M16, 2026-12-08, pruebas sin cambio de comportamiento).**

- La prueba «RN-EST-01 · una orden que volvió de aprobación responde 409…» de `market.integration.test.ts` lleva su propio límite de 20 s, con un comentario que dice por qué: cinco escrituras contra Postgres real más el primer arranque de Fastify con el router de market del archivo.
- No se partió: el caso es uno solo (la historia de transiciones que impide borrar) y partirlo duplicaría la preparación.
- El resto del archivo sigue con los 5 s por defecto. Que el CI no la vuelva a mostrar en rojo por carga solo se comprueba con el tiempo: si reaparece, la causa ya no es el límite.

**PRs:** [rama chore/b3-liviano-pruebas-api](https://github.com/josediaz33/joda/pulls?q=head%3Achore%2Fb3-liviano-pruebas-api)
