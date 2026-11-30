# WP-A10 — Dataset dorado: estructura, runner y los casos…

**Estado:** ☑ hecho · **Bloque:** A · **Depende de:** A04–A09 · [Índice](../../backlog.md)

## Paquete

Dataset dorado: estructura, runner y los casos sembrados desde los ejemplos ya verificados de `docs/domain-rules.md` (no operaciones reales — ver WP-A10b y la nota debajo de la tabla)

## Criterio de aceptación

Corre en CI; cada caso cita su origen y declara `origen` (ejemplo trabajado de `domain-rules.md` / operación real)

## Resolución (resumen)

**Nota sobre A10.** Los valores esperados salen de la operación histórica real, no de lo que devuelve el código nuevo. Si no coinciden, hay que averiguar cuál de los dos está mal — y a veces es el sistema viejo.

**Resolución (A10) — alcance partido en dos, decisión de José al tomar el WP.** El criterio original pedía veinte operaciones reales; al tomar el WP no había ninguna disponible todavía (el export del v2 es WP-D01, todavía pendiente). En vez de frenar la sesión sin nada entregado, José decidió sembrar el dataset con los cinco cálculos que `docs/domain-rules.md` ya trae verificados por escrito (costo puesto + costo […]

**Resolución — PR #28 (2026-09-23).** `GLOSARIO.md`, `docs/domain-contracts.md` §8.1 y `docs/testing-strategy.md` §5 ya no dicen "veinte operaciones reales": describen las dos procedencias válidas del campo `origen` (ejemplo trabajado de `domain-rules.md`, u operación real — la única que confirma […]

**PRs:** #28

_Texto completo (3 nota(s)): `git show 0eb6316:docs/backlog.md`, líneas 34–38._
