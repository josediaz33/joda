# WP-E13 — El admin envía Idempotency-Key en las mutaciones…

**Estado:** ☐ pendiente · **Bloque:** E · **Depende de:** E06, E07 · [Índice](../backlog.md)

## Paquete

El admin envía `Idempotency-Key` en las mutaciones irreversibles

## Criterio de aceptación

docs/api-conventions.md §5. WP-E06 lo hace en ajuste y apertura: la clave nace al confirmar, se reutiliza al reintentar y la mutación sale sola en su petición (`splitLink` en `api.ts`). Falta `inventory.decant.start`/`.execute` de WP-E07 y toda mutación irreversible nueva (ventas, recepciones, señas). **El generador hoy vive en `components/inventory/idempotency.ts`: al sumar decant, se mueve a un lugar común (`apps/admin/src/lib/`).** Una prueba por mutación de que el reintento reutiliza la clave y de que dos operaciones iguales mandan claves distintas, y la regla en `docs/frontend-spec.md`.
