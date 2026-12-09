# WP-C26b — POST multipart a /trpc responde 500, no 415

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C01 · [Índice](../backlog.md)

## Paquete

Un `POST` con `Content-Type: multipart/form-data` a cualquier `/trpc/*` responde 500 en vez de un 4xx claro.

## Criterio de aceptación

Un `POST` multipart (o de otro tipo de contenido que tRPC no acepta) a `/trpc/*` responde 415 o 400 con un error en español y la forma de `docs/api-conventions.md` §4.1, sin registrar un 500. Lleva una prueba con `app.inject` contra `buildServer`.

## Notas

Hallazgo de la revisión de WP-C26 (PR #153), **reproducido sobre `origin/main` (76c4d68)**, así que no lo causa C26. `@fastify/multipart` (registrado por `modules/media/httpRoutes.ts`, con alcance global) deja en `req.body` un objeto que `incomingMessageToRequest` del adaptador de tRPC (`@trpc/server` 11.19, `node-http`, `createBody`) intenta pasar por `JSON.stringify`, y falla con «Converting circular structure to JSON». El error ocurre antes de `createContext`, así que no llega a ningún procedimiento ni escribe nada; el riesgo es ruido en los registros y un 500 en vez de un rechazo limpio. Salida posible: un `preValidation` o un `onRequest` en la ruta `/trpc/:path` que rechace todo `Content-Type` distinto de `application/json`.
