# WP-M21 — Endurecer el job E2E smoke del CI

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** M18 · [Índice](../backlog.md)

## Paquete

Endurecer el job `E2E smoke` del CI

## Criterio de aceptación

Hallado en la ronda 1 de la revisión de #114, no bloqueante. (1) Las acciones del job (`checkout@v4`, `cache@v4`, `upload-artifact@v4`) van por etiqueta de versión mayor, no por SHA. (2) El job hace cuatro descargas anónimas de Docker Hub (Postgres, Redis, GoTrue, nginx) y puede topar con el límite de pulls de la IP del runner: autenticarse con una cuenta o espejar las imágenes. (3) La clave de caché de Playwright (`playwright-${{ runner.os }}-1.64.1`) repite a mano la versión de `e2e/package.json`: derivarla del archivo. Criterio: las tres resueltas sin cambiar lo que el job comprueba.
