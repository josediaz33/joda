# WP-C08d — catalog.variant.update no protege is_serialized si hay…

**Estado:** ☑ hecho · **Bloque:** C · **Depende de:** C08, C12 · [Índice](../../backlog.md)

## Paquete

`catalog.variant.update` no protege `is_serialized` si hay unidades registradas

## Criterio de aceptación

RN-SER-02 solo se impone al dar de alta una unidad: `updateVariantInput` acepta `isSerialized` sin guarda, así que se puede apagar con unidades serializadas ya registradas contra sus lotes. Encontrado en la revisión cruzada de C11/C12. El criterio: apagar `is_serialized` de una variante con unidades registradas se rechaza con un error en español, con test. Encender no tiene ese problema

## Resolución (resumen)

**Resolución (C08d, 2026-10-11).** `updateVariant` rechaza apagar `is_serialized` de una variante que tiene unidades registradas, con 409 `CONFLICT_VARIANT_HAS_SERIAL_UNITS` y un mensaje en español (`details.registered` lleva la cantidad). Cuentan las unidades de **todos** los estados, las vendidas […]

**PRs:** #98

_Texto completo (1 nota(s)): `git show 0eb6316:docs/backlog.md`, líneas 838–838._
