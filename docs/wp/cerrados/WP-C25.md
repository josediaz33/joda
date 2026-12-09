# WP-C25 — Observabilidad: bitácoras estructuradas, identificador…

**Estado:** ☑ hecho · **Bloque:** C · **Depende de:** C01 · [Índice](../../backlog.md)

## Paquete

Observabilidad: bitácoras estructuradas, identificador de correlación, alertas de negocio

## Criterio de aceptación

RNF-OBS-01…04; las seis alertas configuradas

- **Logs (de WP-E08c, revisión del #152):** reutilizar `apiLoggerOptions` (`apps/api/src/requestLog.ts`) también en `mediaServer.ts` y revisar las vías de `reply.js` de Fastify que registran la URL cruda (con el query string).

## Resolución

**Resolución (C25, 2026-12-09, CRÍTICO: bitácoras y datos personales; 3 rondas).** RNF-OBS-01, 02 y 04 hechos; RNF-OBS-03 (las seis alertas) partido a WP-C25b por presupuesto.

- **Id de correlación:** cada petición tiene un UUID que genera siempre el servidor (el `x-request-id` de afuera se ignora). Va en cada línea como `requestId`, en la cabecera `x-request-id` de la respuesta, en `error.data.requestId` de tRPC (también cuando el error sale de `createContext`) y en `audit_log.request_id`. Cada corrida de una tarea periódica tiene su `runId`, que llega a `audit_log.request_id`.
- **Bitácora:** `apiServerLogOptions` la comparten la API y el servidor de medios. Con sesión, cada línea lleva `actorId` y `tenantId`; la IP de origen ya no se registra. El gancho `logMethod` calcula el mensaje antes de que pino lo arme (sin query string; sin el mensaje crudo de un error); `formatters.log` tacha claves sensibles en cualquier nivel, sin importar mayúsculas (`logRedaction.ts`).
- **Errores:** `errorLog.ts` serializa una lista cerrada de campos (de la base: tipo, SQLSTATE, restricción, traza; nunca mensaje ni `detail`). Todo 5xx de tRPC y de `/media/products` se reporta («error no controlado», sin la entrada) y `uncaughtExceptionMonitor` cubre lo que escapa a todo.
- Pruebas: `observability.test.ts`, `observability.integration.test.ts` (sesión real, `catchDatabaseErrors`, medios), `errorLog.test.ts`, `scheduler.test.ts` y el caso de `runId` en `reservations.integration.test.ts`. Sin migraciones.
- Decisiones en `docs/decisiones/WP-C25.md` (6 filas). Fuera de alcance: WP-C25b (alertas), WP-C25c (seguimiento externo: necesita cuenta), WP-C25d (el admin muestra el id), WP-C25e (índice de `audit_log.request_id`: migración, ver nota).
- **Límites conocidos** en `security-spec.md` §9: el logger hijo (`log.child`) no pasa por la tachadura; un texto libre solo se sanea si la ruta empieza con `/` (lineal, con tope de largo); Node imprime en stderr el mensaje crudo de un error no capturado. `main()` conecta `reportProcessLevelErrors` sin prueba propia (la función sí está probada).

**PRs:** [#155](https://github.com/josediaz33/joda/pull/155)
