# WP-C08h — Decidir con José qué pasa con las variantes al cambiar…

**Estado:** ☑ hecho · **Bloque:** C · **Depende de:** C08f · [Índice](../../backlog.md)

## Paquete

Decidir con José qué pasa con las variantes al cambiar `requires_serial`

## Criterio de aceptación

Resuelto el 2026-10-11, decisión de José: **se propaga**. `catalog.product.update` fija `is_serialized` en las variantes del reloj; rechaza (409) pasar a «sí» con una variante en ml y pasar a «no» con unidades registradas. Ver la resolución de C08h abajo

## Resolución (resumen)

**Resolución (C08h, 2026-10-11).** Decisión de José: cambiar `requires_serial` de un reloj **se propaga** a sus variantes. `catalog.product.update` (`planRequiresSerialPropagation`, `apps/api/src/modules/catalog/service.ts`) decide qué variantes cambian y rechaza lo que no se puede propagar **antes de escribir**, así que un rechazo no deja el cambio a medias; después fija `is_serialized` de las que difieren con una […]

- **Solo propaga si el valor cambia.** Compara con el valor vigente, leído con la fila bloqueada. El formulario del admin reenvía `watchDetails` completo al guardar: sin esto, cada edición de un reloj revalidaría sus variantes, y una variante anterior a E05c (o unidades registradas) frenaría cambios que no tienen que ver.

_Texto completo (2 nota(s)): `git show 0eb6316:docs/backlog.md`, líneas 826–834._
