# WP-C16d — Admin: guardar y convertir escenarios de sourcing

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C16b · [Índice](../backlog.md)

## Paquete

Conectar la vista previa de sourcing de `apps/admin` (WP-C16) a `market.sourcing.*` (WP-C16b)

## Criterio de aceptación

Los botones «Guardar» y «Convertir» de `apps/admin/src/routes/Sourcing.tsx`, hoy deshabilitados, llaman a `market.sourcing.create` y `market.sourcing.convert` (con `Idempotency-Key`); lista de escenarios guardados con `list`/`byId`; errores de la API (alternativa a elegir, fx o moneda mezclados, 409 ya convertido) con mensajes en español; el formulario sigue usando `createSourcingScenarioInput` de `packages/contracts` (ahora con las reglas entre campos). Los textos que dicen que falta la API se quitan al conectar: «todavía no hay dónde guardar el escenario ni convertirlo en orden de compra (WP-C16b)» (`Sourcing.tsx`, línea ~279), los dos `title` «Disponible cuando WP-C16b conecte la API.» (~639 y ~646) y el comentario inicial del archivo.tsx`, `title` de «Guardar» y «Convertir» y la nota de la pantalla) se quitan al conectarlos. Sin comparación en el servidor (C16e).
