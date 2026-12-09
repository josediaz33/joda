# WP-C25 — Observabilidad: bitácoras estructuradas, identificador…

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C01 · [Índice](../backlog.md)

## Paquete

Observabilidad: bitácoras estructuradas, identificador de correlación, alertas de negocio

## Criterio de aceptación

RNF-OBS-01…04; las seis alertas configuradas

- **Logs (de WP-E08c, revisión del #152):** reutilizar `apiLoggerOptions` (`apps/api/src/requestLog.ts`) también en `mediaServer.ts` y revisar las vías de `reply.js` de Fastify que registran la URL cruda (con el query string).
