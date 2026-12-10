# WP-E15c — La API rechaza los lotes tRPC de ruta larga

**Estado:** ☐ pendiente · **Bloque:** E · **Depende de:** — · **Nivel:** NORMAL · [Índice](../backlog.md)

## Paquete

Fastify limita cada parámetro de ruta a 100 caracteres (`maxParamLength`). El cliente agrupa en una sola petición las consultas del mismo instante (`/trpc/a,b,c`): si esa lista pasa de 100 caracteres, la API responde 414 (`FST_ERR_MAX_PARAM_LENGTH`) y fallan **todas**. Visto en WP-E15 con cinco consultas del inicio; comprobado con `buildServer` (89 caracteres pasa, 107 da 414). Cualquier pantalla que pida varias cosas a la vez (por ejemplo varias `catalog.variant.byId`) está expuesta.

## Criterio de aceptación

- La API admite el lote más largo que el admin puede armar (`maxParamLength` en las opciones de Fastify, como indica el adaptador de tRPC), con un tope en el cliente (`maxItems` o `maxURLLength`).
- Un test de la API con un lote de ruta de más de 100 caracteres.
- Revisar si la excepción de `dashboard.*` en `apps/admin/src/api.ts` sigue haciendo falta (puede quedar: cada bloque del inicio falla por separado).
