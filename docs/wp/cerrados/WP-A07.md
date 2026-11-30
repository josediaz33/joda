# WP-A07 — packages/domain/decant: planificación, ejecución, merma…

**Estado:** ☑ hecho · **Bloque:** A · **Depende de:** A03, A06 · [Índice](../../backlog.md)

## Paquete

`packages/domain/decant`: planificación, ejecución, merma en tres componentes, disponibilidad

## Criterio de aceptación

RN-FRA-01…06; el caso Layton da COGS 131.210; casos borde 1-4 del catálogo (el 5 no aplica a decant/, ver WP-A13 y la nota debajo de la tabla)

## Resolución (resumen)

**Casos borde cubiertos por A07 — el catálogo pide "1 a 5", acá van 1 a 4.** El criterio de aceptación original pedía test para los casos borde 1-5 del catálogo de `docs/domain-rules.md`. Los casos 1-4 son de fraccionamiento (`planDecant`/`executeDecant`, `decant/planning.ts` y […]

**Decisiones de forma de A07, deliberadas y documentadas en el código — no desviaciones silenciosas de `docs/domain-contracts.md` §6.2.**

- `planDecant` recibe `bulkLot: LotSnapshot` en vez del `bulkAvailable: Quantity` suelto que lista la referencia, para poder validar el lote de origen antes de reservar. **Esa validación (`assertBulkLotIsDecantable`) es incompleta, no completa sobre otro criterio** — corregido tras revisión, la […]

_Texto completo (3 nota(s)): `git show 0eb6316:docs/backlog.md`, líneas 52–58._

## Ver también

- La nota de [WP-A14](../WP-A14.md) también menciona a este WP.
