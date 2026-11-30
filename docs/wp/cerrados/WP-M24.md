# WP-M24 — Fallos intermitentes del humo de Playwright justo…

**Estado:** ☑ hecho · **Bloque:** C · **Depende de:** M18, E04b · [Índice](../../backlog.md)

## Paquete

Fallos intermitentes del humo de Playwright justo después de un ingreso

## Criterio de aceptación

**Resuelto (2026-11-02, PR #117):** ver «Resolución (M24)».

## Resolución (resumen)

**Resolución (M24, 2026-11-02, PR #117; cierra también WP-E04b).** Causa 1, el humo: `loginAs` daba el ingreso por hecho al ver «Salir», que «Verificar segundo factor» también tiene; el `goto` siguiente abandonaba `auth.mfa.verify` en vuelo y la página nueva leía la sesión aún pendiente […]

**PRs:** #117, #115

_Texto completo (1 nota(s)): `git show 0eb6316:docs/backlog.md`, líneas 679–682._
