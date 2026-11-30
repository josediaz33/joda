# WP-C08b — Verificar pertenencia al tenant de brandId y…

**Estado:** ☑ hecho · **Bloque:** C · **Depende de:** C08, B08 · [Índice](../../backlog.md)

## Paquete

Verificar pertenencia al tenant de `brandId` y `sourceVariantId` en `catalog.service.ts`

## Criterio de aceptación

`createProduct` y `createVariant`/`updateVariant` leen esos ids bajo RLS (mismo patrón que `assertCategoryAndTagIdsExist`/`findProductRow`) antes del `INSERT`/`UPDATE`, con tests de aislamiento cruzado (id de otro tenant se rechaza). Riesgo alto: mismo patrón que motivó WP-B08

## Resolución (resumen)

**Resolución (C08b, 2026-10-09).** `createProduct` y `updateProduct` leen `brandId`, y `createVariant` y `updateVariant` leen `sourceVariantId`, bajo RLS y dentro de la transacción, antes del `INSERT`/`UPDATE` (`assertBrandExists` y `assertSourceVariantExists`, […]

_Texto completo (1 nota(s)): `git show 0eb6316:docs/backlog.md`, líneas 836–836._
