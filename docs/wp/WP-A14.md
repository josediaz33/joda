# WP-A14 — packages/domain/decant/waste.ts: merma por evaporación

**Estado:** ☐ pendiente · **Bloque:** A · **Depende de:** A07 · [Índice](../backlog.md)

## Paquete

`packages/domain/decant/waste.ts`: merma por evaporación

## Criterio de aceptación

RN-FRA-05 nombra la evaporación como tercer componente pero no la define; fórmula acordada con el negocio, implementada en `waste.ts` con sus tests (ver nota debajo de la tabla: bloqueada además por una decisión de negocio, no solo por A07)

## Decisiones y notas

**WP-A14 (evaporación) — bloqueada por algo más que A07.** No alcanza con que A07 esté hecha: nadie puede empezar A14 hasta que el negocio defina la fórmula de `evaporation_ml_year` (no hay una en `docs/domain-rules.md`, `GLOSARIO.md` ni los ADR). "Depende de A07" en la tabla es necesario pero no suficiente — falta la decisión de negocio, que no es una dependencia técnica y por eso no entra en esa columna.
