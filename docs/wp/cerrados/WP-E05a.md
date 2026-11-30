# WP-E05a — Valores por defecto de negocio en packages/contracts

**Estado:** ☑ hecho · **Bloque:** E · **Depende de:** C08 · [Índice](../../backlog.md)

## Paquete

Valores por defecto de negocio en `packages/contracts` (merma, decantable, garantía, política de variante)

## Criterio de aceptación

Test contra Postgres migrado: cada constante coincide con el DEFAULT de su columna, y falla si uno cambia sin el otro. E05 precarga desde estas constantes; su rama hoy las pisa con ceros

## Resolución (resumen)

**Resolución (E05a, 2026-10-03).** `packages/contracts/src/catalog-defaults.ts` exporta `PERFUME_DEFAULTS`, `WATCH_DEFAULTS` y `VARIANT_DEFAULTS` con el DEFAULT efectivo de `perfume_details`, `watch_details` y `product_variants`. Quedaron fuera `allocation_policy` e `is_serialized` (dependen de la […]

**Resolución (decisiones de José sobre los valores por defecto de #90, 2026-10-07).** Migración `0035_business_defaults_decisions.sql` y `packages/contracts/src/catalog-defaults.ts`, sin marcas de pendiente.

- **`waste_factor` pasa de 0,02 a 0,05.** José pierde entre 0,3 y 0,5 ml por decant de 10 ml (3 a 5 %) y se toma el extremo alto: este factor se usa para reservar líquido (RN-FRA-02, RN-FRA-06), el costo sale de la merma real cargada en cada orden (RN-FRA-04), y es preferible reservar de más que prometer un decant que no alcance. **Matiz que la revisión cruzada encontró (resuelto el 2026-10-07):** la pantalla de […]

**PRs:** #90, #86

_Texto completo (3 nota(s)): `git show 0eb6316:docs/backlog.md`, líneas 1103–1110._
