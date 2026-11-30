# WP-M06 — Excluir apps/api/dist de Vitest y estabilizar…

**Estado:** ☑ hecho · **Bloque:** C · **Depende de:** M01 · [Índice](../../backlog.md)

## Paquete

Excluir `apps/api/dist` de Vitest y estabilizar `sessionContextAudit.test`

## Criterio de aceptación

`apps/api/vitest.config.ts` excluye `dist/**`; el guarda de B13 resuelve la raíz sin depender de la ubicación del test; `pnpm test` pasa localmente con `apps/api/dist` presente. Implementar en una sesión de Claude por tratarse de `apps/api`.

## Resolución (resumen)

**Resolución (M06, 2026-09-29).** Eran dos defectos con un mismo síntoma, y el segundo era el que importaba. Con un `apps/api/dist` en disco (`pnpm build`), Vitest descubría 25 archivos de test compilados y cada test corría dos veces. Además, `sessionContextAudit.test` (el guarda de B13) anclaba el […]

_Texto completo (1 nota(s)): `git show 0eb6316:docs/backlog.md`, líneas 702–702._
