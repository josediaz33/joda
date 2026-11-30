# WP-M05 — Estabilizar bajo carga: test de colores de…

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** — · [Índice](../backlog.md)

## Paquete

Estabilizar bajo carga: test de colores de `packages/config` y suites con Testcontainers

## Criterio de aceptación

El test pasa al correr en paralelo con las demás verificaciones sin agotar 30 s; justificar un timeout mayor o evitar leer archivos en cada caso. La revisión de WP-E02 observó un timeout y una repetición exitosa. **Ampliado (2026-09-30):** la fila solo cubría el test de colores y no la inestabilidad de las suites con Testcontainers cuando otra sesión usa Docker (ver la nota debajo). Criterio adicional: `pnpm test` de `apps/api` y `pnpm --filter @joda/db test` pasan sin `Hook timed out` con otros contenedores de Postgres activos en la misma máquina.

## Decisiones y notas

**WP-M05, ampliado (2026-09-30).** La fila cubría solo el test de colores de `packages/config` (timeout de 30 s). No cubría otro síntoma que parece tener la misma causa, la carga de la máquina, y que vieron las revisiones cruzadas de WP-M06 y WP-B16 con otra sesión usando Docker (unos 15 contenedores `postgres:16` activos): en `apps/api`, 7 de 25 archivos de integración fallaron con `Hook timed out in 10000ms` en el `afterAll` (`db.$disconnect(); testDb.stop()`), y en `packages/db`, 4 de 4 con `Hook timed out in 60000ms` en `startTestDb`. Repetidas con menos carga, ambas suites pasaron completas (163/163 y 395/395). Ningún PR tocaba timeouts, y la contención de Docker es la atribución del revisor, no una medición. Opciones a evaluar: subir `hookTimeout` donde corresponda, limitar cuántos contenedores arranca la suite a la vez (`fileParallelism` o `maxWorkers`), o compartir un contenedor entre archivos.
