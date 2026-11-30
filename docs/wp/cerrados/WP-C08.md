# WP-C08 — Módulo catálogo: productos, verticales, categorías,…

**Estado:** ☑ hecho · **Bloque:** C · **Depende de:** C02 · [Índice](../../backlog.md)

## Paquete

Módulo catálogo: productos, verticales, categorías, tags, variantes, BOM

## Criterio de aceptación

RF-CAT-01…07; DTO público sin costos, con test que lo verifica

## Resolución (resumen)

**Resolución (C08, 2026-09-22, PR #46).** CRUD administrativo (`staffProcedure`, 19 procedimientos bajo `catalog.*`) para las tres verticales (perfume, reloj, accesorio) sobre el esquema CTI+facetas del Bloque B: productos con su detalle tipado, árbol de categorías con `path` materializado y […]

- **DTO público y administrativo son esquemas Zod DISTINTOS** (`packages/contracts/src/catalog.ts`), no el mismo con campos opcionales: `publicProduct` expone solo `facets` (un `Record` genérico, sin unión discriminada por vertical) y `publicVariant` expone `inStock: boolean`, nunca la cantidad. […]

Verificado con Postgres/Redis reales (Testcontainers, `apps/api/src/modules/catalog/catalog.integration.test.ts`, HTTP real vía `app.inject`, 7 casos): categoría raíz + hija con `path` encadenado; producto perfume con categoría primaria y tag; productos watch/accessory con su detalle tipado; […]

**Primera revisión cruzada de C08 (2026-09-22).** No encontró violaciones de reglas no negociables ni de ADR (ADR-005, ADR-006 verificados explícitamente). El hallazgo más serio, corregido en la misma rama: `assertNoForbiddenKeys` (el test de claves prohibidas) tenía un `default` que ignoraba en […]

**Segunda revisión cruzada de C08 (2026-09-22).** Repitió las siete preguntas contra el estado ya corregido, sin dar las correcciones anteriores por buenas — reprodujo el bug del `default` silencioso con un esquema con `bigint` anidado para confirmar que el código viejo lo dejaba pasar y el nuevo lo rechaza. No encontró hallazgos bloqueantes. Dos notas de prolijidad documental, corregidas: `docs/api-conventions.md` […]

**PRs:** #46

_Texto completo (5 nota(s)): `git show 0eb6316:docs/backlog.md`, líneas 804–816._
