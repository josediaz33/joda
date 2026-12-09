# WP-C25 — Observabilidad: bitácoras estructuradas, identificador…

**Estado:** ☑ hecho · **Bloque:** C · **Depende de:** C01 · [Índice](../../backlog.md)

## Paquete

Observabilidad: bitácoras estructuradas, identificador de correlación, alertas de negocio

## Criterio de aceptación

RNF-OBS-01…04; las seis alertas configuradas

- **Logs (de WP-E08c, revisión del #152):** reutilizar `apiLoggerOptions` (`apps/api/src/requestLog.ts`) también en `mediaServer.ts` y revisar las vías de `reply.js` de Fastify que registran la URL cruda (con el query string).

## Resolución

**Resolución (C25, 2026-12-08, NORMAL).** RNF-OBS-01, 02 y 04 hechos; RNF-OBS-03 (las seis alertas) partido a WP-C25b por presupuesto, como pidió José.

- **Id de correlación:** cada petición tiene un UUID (antes «req-1», que se repetía entre procesos) o el de `x-request-id` si cumple `[A-Za-z0-9_-]{8,64}`. Va en cada línea como `requestId`, en la cabecera `x-request-id` de la respuesta, en `error.data.requestId` de tRPC y en `audit_log.request_id`. Cada corrida de una tarea periódica tiene su `runId` (bitácora y auditoría de la liberación de reservas).
- **Bitácora estructurada:** `apiServerLogOptions` (`requestLog.ts`) la comparten la API y el servidor de medios (con su 404 sin query string). Con sesión, cada línea lleva `actorId` y `tenantId`. Los mensajes de texto pierden el query string (las vías de `reply.js`). Cabeceras de sesión, CSRF y `password` salen tachadas.
- **Errores (RNF-OBS-04):** `errorLog.ts` serializa una lista cerrada de campos; de un error de la base, tipo, SQLSTATE, restricción y marcos de la traza, nunca el mensaje ni `detail`. Todo 500 de tRPC se reporta («error no controlado», con procedimiento e id, sin la entrada); el traducido por el mapeador conserva el SQLSTATE original. `uncaughtExceptionMonitor` reporta lo que escapa a todo manejador.
- Pruebas: `observability.test.ts`, `errorLog.test.ts`, el caso nuevo de `scheduler.test.ts`. Sin migraciones.
- Decisiones en `docs/decisiones/WP-C25.md` (4 filas). Fuera de alcance: WP-C25b (alertas), WP-C25c (sistema de seguimiento externo: necesita cuenta), WP-C25d (el admin muestra el id).

**PRs:** [rama `feat/c25-observabilidad`](https://github.com/josediaz33/joda/pulls?q=is%3Apr+head%3Afeat%2Fc25-observabilidad)
