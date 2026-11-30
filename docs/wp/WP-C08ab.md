# WP-C08ab — El componente de un BOM no se valida

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C08, C13 · [Índice](../backlog.md)

## Paquete

El componente de un BOM no se valida (`createBomComponent`) y `decant` ordena un lote `serial` por `id`

## Criterio de aceptación

Hallazgo de la revisión de #116 (WP-E05d), previo a E05d. `createBomComponent` (`apps/api/src/modules/catalog/service.ts`) exige que el padre sea `decant` (RN-CAT-01) pero no mira el tipo del componente: acepta cualquier variante, también un reloj. `decant` (`apps/api/src/modules/decant/service.ts`, `chooseSupplyLot`) ordena los lotes de ese componente con `selectLotsByPolicy`, que para `serial` y `manual` los ordena por `id`, sin elección explícita. No se espera que un reloj sea insumo, y E05d no lo causa ni lo empeora, pero tampoco hay una guarda. Decidir: exigir `variant_type = supply` en el componente (y qué hacer con los BOM existentes) o rechazar en `decant` un componente cuya política no sea `fifo`/`fefo`. Criterio de aceptación: con la primera opción, `createBomComponent` con un componente que no sea `supply` devuelve 409, con prueba (y una decisión escrita sobre los BOM existentes); con la segunda, `decant` rechaza con 409 un insumo cuya política no sea `fifo`/`fefo`, con prueba. `decant` está bajo el carril DB: no se arregló en E05d
