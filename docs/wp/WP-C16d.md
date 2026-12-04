# WP-C16d — Admin: guardar y convertir escenarios de sourcing

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C16b · [Índice](../backlog.md)

## Paquete

Conectar la vista previa de sourcing de `apps/admin` (WP-C16) a `market.sourcing.*` (WP-C16b)

## Criterio de aceptación

Los botones «Guardar» y «Convertir» de `apps/admin/src/routes/Sourcing.tsx`, hoy deshabilitados, llaman a `market.sourcing.create` y `market.sourcing.convert` (con `Idempotency-Key`); lista de escenarios guardados con `list`/`byId`; errores de la API (alternativa a elegir, fx o moneda mezclados, 409 ya convertido) con mensajes en español; el formulario sigue usando `createSourcingScenarioInput` de `packages/contracts` (ahora con las reglas entre campos). Sin comparación en el servidor (C16e).
