# WP-C25c — Reporte de errores a un sistema de seguimiento externo

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C25 · [Índice](../backlog.md)

## Paquete

RNF-OBS-04 pide que los errores no controlados lleguen a un sistema de seguimiento con traza y contexto. WP-C25 los deja en la bitácora estructurada (`reportUnhandledError`, `apps/api/src/errorLog.ts`, mensaje «error no controlado»); falta el sistema externo.

## Criterio de aceptación

José elige el servicio (Sentry, GlitchTip u otro) y crea la cuenta: **hace falta una credencial externa**, por eso no entró en WP-C25. Un adaptador detrás de `reportUnhandledError` envía el error ya serializado por `serializeErrorForLog` (sin mensaje ni `detail` de la base), con `requestId`, `actorId`, `tenantId` y procedimiento, nunca la entrada. La credencial se valida con Zod al arrancar (`docs/security-spec.md` §8) y, sin ella, el proceso sigue solo con la bitácora. Prueba con un transporte falso.
