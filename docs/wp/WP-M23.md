# WP-M23 — assertLocalDiskStorageAllowedInProduction compara…

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C09 · [Índice](../backlog.md)

## Paquete

`assertLocalDiskStorageAllowedInProduction` compara `NODE_ENV` sin normalizar

## Criterio de aceptación

Hallado en la ronda 2 de la revisión de #114; heredado de main, misma familia que la baranda de `scripts/dev/` corregida en M18. `apps/api/src/adapters/storage/localDiskStorage.ts` compara `nodeEnv === "production"`: con `NODE_ENV=Production` o con espacios no se activa la negativa a usar disco local en producción. Criterio: comparar con `trim().toLowerCase()`, con prueba de las grafías (`Production`, ` production`, `production` seguido de un salto de línea), y revisar si otro arranque de la API compara `NODE_ENV` igual.
