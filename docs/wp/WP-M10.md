# WP-M10 — Tipado tRPC de punta a punta para el admin

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** E04 · [Índice](../backlog.md)

## Paquete

Tipado tRPC de punta a punta para el admin

## Criterio de aceptación

Exponer el tipo `AppRouter` por `packages/sdk` o como importación solo de tipos; reemplazar el cliente tRPC sin tipos de `apps/admin/src/api.ts`. Un nombre de procedimiento incorrecto falla `typecheck`, sin dependencia de runtime entre apps.
