# WP-C01 — Esqueleto Fastify + tRPC, contexto de petición,…

**Estado:** ☑ hecho · **Bloque:** C · **Depende de:** A11, B04 · [Índice](../../backlog.md)

## Paquete

Esqueleto Fastify + tRPC, contexto de petición, mapeador de errores de PostgreSQL

## Criterio de aceptación

Un procedimiento de ejemplo responde tipado; un `CHECK` violado devuelve error en español

## Resolución (resumen)

**Resolución (C01, 2026-09-18).** `apps/api` monta tRPC sobre el Fastify de WP-A02 vía `@trpc/server/adapters/fastify` (`fastifyTRPCPlugin`, prefijo `/trpc`). El contexto de petición (`apps/api/src/trpc/context.ts`) trae `requestId` real (el `req.id` que Fastify ya genera por petición) y […]

**Hallazgo — `@joda/contracts` no tenía `main`/`types`/`exports`.** WP-C01 es el primer import real entre paquetes del monorepo (`apps/api` → `@joda/contracts`, reusando `idSchema`/`moneySchema`/`paginationInputSchema`/`paginatedOutputSchema` para el procedimiento de ejemplo). […]

**Hallazgo, no corregido de paso — cada paquete con `tsc -p tsconfig.json` (sin excluir tests) corre sus tests dos veces.** `vitest run` descubre tanto `src/**/*.test.ts` como `dist/**/*.test.js`, porque el build no excluye los archivos de test del `outDir`. Preexistente desde WP-A11 […]

**Matiz de la revisión cruzada de C01 — `exampleRouter.ts` no declara `meta.permission`.** `.claude/rules/api.md` exige que todo procedimiento lo declare, sin excepción textual, y `docs/api-conventions.md` §9 dice que un procedimiento sin `meta.permission` "falla en el arranque" — ese chequeo es el […]

**Riesgo señalado en la revisión cruzada de C01, para vigilar en WP-C02.** `PgError` (`apps/api/src/middleware/errorMapper.ts`) es hoy un tipo estructural sin ninguna conexión real a Postgres detrás — nada verifica todavía que el cliente que C02 conecte (`pg` crudo o a través de Prisma) exponga […]

_Texto completo (5 nota(s)): `git show 0eb6316:docs/backlog.md`, líneas 706–714._
