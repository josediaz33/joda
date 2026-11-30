# WP-M01 — Tarea de mantenimiento

**Estado:** ☑ hecho · **Bloque:** C · **Depende de:** — · [Índice](../../backlog.md)

## Paquete

Tarea de mantenimiento — excluir `dist/` de la configuración de Vitest

## Criterio de aceptación

`packages/domain/vitest.config.ts` excluye `dist/**`; M01 cubrió solo `@joda/domain`. El caso de `apps/api` lo cerró WP-M06; el de `@joda/contracts` sigue abierto en WP-M07.

## Resolución (resumen)

**WP-M01.** Vitest 5 no excluye `dist/` por defecto (`defaultExclude` solo trae `node_modules` y `.git`), por lo que los tests compilados pueden duplicarse o fallar. M01 se cerró únicamente para `@joda/domain` con `exclude: [...defaultExclude, "dist/**"]` en `packages/domain/vitest.config.ts`; no […]

**Hallazgo, resuelto de paso — WP-M01 pasó de "duplica en silencio" a "rompe `pnpm test`" en cuanto `@joda/domain` tuvo un consumidor real.** Antes de C03, nada importaba `@joda/domain` desde otro paquete, así que Turborepo nunca construía su `dist/` como prerrequisito de ningún otro […]

**Hallazgo — los ids "11111111-…"/"22222222-…" de `packages/db/tests/smoke_business_flow.sql` no son UUID v4 válidos.** Postgres los acepta sin quejarse (el tipo `uuid` no exige versión ni variante RFC 4122), pero `packages/contracts/src/shared/id.ts` (`z.string().uuid()`, Zod 4) sí los exige — y […]

_Texto completo (3 nota(s)): `git show 0eb6316:docs/backlog.md`, líneas 696–696, 729–731._
