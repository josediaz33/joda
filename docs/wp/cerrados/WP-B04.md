# WP-B04 — Prisma por introspección + script db:pull +…

**Estado:** ☑ hecho · **Bloque:** B · **Depende de:** B01 · [Índice](../../backlog.md)

## Paquete

Prisma por introspección + script `db:pull` + `schema.prisma` commiteado

## Criterio de aceptación

El cliente tipado compila y expone los 61 modelos

## Resolución (resumen)

**Resolución (B04, 2026-09-17, PR #30).** `packages/db/prisma/schema.prisma` se regenera con `pnpm db:pull` (`prisma db pull` + `prisma generate`, Prisma 6.19.3 — se evaluó y se descartó Prisma 7 porque elimina `datasource.url = env(...)` para el CLI y exige `prisma.config.ts` con un driver […]

**Revisión cruzada de B04 (2026-09-17).** El primer pase dejó el criterio de aceptación ("el cliente compila y expone los 61 modelos") verificado a mano una sola vez, sin nada que lo protegiera de una regresión futura, y con tres deudas de documentación. Se corrigió en la misma rama:

- `scripts/verify-prisma-client.mjs`, nuevo, corre al final de `db:pull` y falla si el cliente generado no expone la misma cantidad de modelos + vistas que declara `schema.prisma` (no hardcodea "61": lee el propio archivo).

**PRs:** #30

_Texto completo (3 nota(s)): `git show 0eb6316:docs/backlog.md`, líneas 132–141._
