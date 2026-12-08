# WP-C16d — Admin: guardar y convertir escenarios de sourcing

**Estado:** ☑ hecho · **Bloque:** C · **Depende de:** C16b · [Índice](../../backlog.md)

## Paquete

Conectar la vista previa de sourcing de `apps/admin` (WP-C16) a `market.sourcing.*` (WP-C16b)

## Criterio de aceptación

Los botones «Guardar» y «Convertir» de `apps/admin/src/routes/Sourcing.tsx`, hoy deshabilitados, llaman a `market.sourcing.create` y `market.sourcing.convert` (con `Idempotency-Key`); lista de escenarios guardados con `list`/`byId`; errores de la API (alternativa a elegir, fx o moneda mezclados, 409 ya convertido) con mensajes en español; el formulario sigue usando `createSourcingScenarioInput` de `packages/contracts` (ahora con las reglas entre campos). Los textos que dicen que falta la API se quitan al conectar: «todavía no hay dónde guardar el escenario ni convertirlo en orden de compra (WP-C16b)» (`Sourcing.tsx`, línea ~279), los dos `title` «Disponible cuando WP-C16b conecte la API.» (~639 y ~646) y el comentario inicial del archivo. Sin comparación en el servidor (C16e).

## Resolución (resumen)

**Resolución (dentro de WP-E09, 2026-12-08).** «Guardar» valida con `createSourcingScenarioInput` y llama a `market.sourcing.create`; «Convertir en orden de compra» se habilita solo con el escenario recién guardado y sin cambios, y solo para quien reúne los permisos que pide el servicio (`sourcing:write`, `purchase_order:write`/`:read`, `supplier:read`). El diálogo de conversión (`ConvertScenarioDialog`) pide proveedor, código y, si hay varias, la alternativa; manda `Idempotency-Key` y la reutiliza mientras el cuerpo no cambie. La lista de guardados (`market.sourcing.list`, `SavedScenarios`) muestra la proyección calculada por el servidor y enlaza la orden de un escenario convertido. Los errores (alternativa a elegir, fx o moneda mezclados, proveedor distinto, ya convertido) se traducen en `purchasingErrors.ts`. Se quitaron los textos y `title` que decían que faltaba la API y el comentario inicial. Detalle en `WP-E09`.

**PRs:** #146
