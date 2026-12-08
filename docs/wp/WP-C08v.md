# WP-C08v — Un CHECK violado por el cliente tipado de Prisma sale…

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C06, C08 · [Índice](../backlog.md)

## Paquete

Un CHECK violado por el cliente tipado de Prisma sale como 500, no como 409

## Criterio de aceptación

Hallazgo de la revisión de #103, **inferido por lectura y no reproducido más allá de C08i**: `errorMapper.ts` solo traduce `PrismaClientKnownRequestError` y los SQLSTATE de `pg`; un CHECK violado por `tx.product_variants.update(...)` llega como un error sin código y sale como 500 `INTERNAL`. C08i cerró el caso de `is_serialized` adelantando el chequeo, pero los demás CHECK de `product_variants` (`size_ml` por tipo, `uom` por tipo, `production_mode` sin `source_variant_id`) probablemente tienen el mismo destino. Criterio: reproducir uno con una prueba que falle; si es cierto, traducir el CHECK (SQLSTATE 23514, o el error que entrega el cliente) a 409 `CONFLICT_CHECK_VIOLATION` en el mapper, con su prueba

## Nivel

**NORMAL** (registrado el 2026-12-08, [#144](https://github.com/josediaz33/joda/pull/144)). Quedó fuera del pulido liviano del catálogo porque cambia el comportamiento de la API: traducir un CHECK violado de 500 a 409 en `errorMapper.ts`. Se toma como WP propio con el revisor `revisor`.
