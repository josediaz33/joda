# WP-C08m — De qué variante se sirve una variante bajo pedido

**Estado:** ☑ hecho · **Bloque:** C · **Depende de:** C08b · [Índice](../../backlog.md)

## Paquete

De qué variante se sirve una variante bajo pedido (`sourceVariantId`)

## Criterio de aceptación

**Resuelto el 2026-10-23, decisión de José.** RN-CAT-06. El origen de una variante bajo pedido es el **granel** (`bulk`, en ml) del **mismo producto**, no la propia variante y de un producto no archivado. El 2026-10-12 José había dicho «`sealed` con `size_ml` no nulo»; el 2026-10-23 aclaró que era un lapsus (el sellado es de donde se abre el frasco, y el granel que nace de la apertura es de donde se decanta, ADR-009 y RN-FRA-07). Entre las dos fechas se implementó lo que no dependía del tipo (#108); ahora `assertSourceVariantUsable` también exige `variant_type = 'bulk'` (400 `VALIDATION_SOURCE_VARIANT_NOT_BULK`). **Qué es de José y qué del desarrollo** (WP-C08t): José decidió el granel del mismo producto, sin archivar; «no la propia variante» viene del hallazgo de #96, y los códigos 400 son del desarrollo. Pruebas: sellado, insumo, tester y decant del mismo producto se rechazan al crear y al actualizar sin cambiar el origen. La prueba de C08b que movía un decant a un insumo se reescribió (no hay un segundo origen válido: `0028` permite un solo granel por producto) y la de `decant.integration` que armaba un decant mal configurado por la API ahora lo hace por SQL, porque el catálogo ya no lo deja. Hallazgo de la revisión cruzada de #96: `assertSourceVariantExists` (C08b) solo exigía que la variante fuera del tenant.

**PRs:** #108, #96
