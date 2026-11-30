# WP-A11 — packages/contracts: esquemas Zod base y convención de…

**Estado:** ☑ hecho · **Bloque:** A · **Depende de:** A03 · [Índice](../../backlog.md)

## Paquete

`packages/contracts`: esquemas Zod base y convención de dinero como string

## Criterio de aceptación

Un procedimiento de ejemplo tipado extremo a extremo compila

## Resolución (resumen)

**Hallazgo de la revisión cruzada de A11, corregido de paso — la excepción de `testing.md` no contemplaba `packages/contracts`.** `.claude/rules/testing.md` exige que cada `describe` cite una `RN-XXX-nn`, con una única excepción escrita para los objetos de valor de `packages/domain/src/shared/`. […]

**Decisión de alcance de A11 — el router de ejemplo no es el router de la API.** El criterio de aceptación pide "un procedimiento de ejemplo tipado extremo a extremo", y `packages/contracts/src/example/ping.ts` lo resuelve con una instancia mínima de tRPC (`initTRPC.create()`) armada solo dentro de ese archivo, para probar que el patrón "Zod en `packages/contracts` + tRPC" compila y corre. No se tocó `apps/api` ni […]

_Texto completo (2 nota(s)): `git show 0eb6316:docs/backlog.md`, líneas 64–66._
