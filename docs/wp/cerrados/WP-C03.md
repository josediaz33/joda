# WP-C03 — Autenticación de personal

**Estado:** ☑ hecho · **Bloque:** C · **Depende de:** C01 · [Índice](../../backlog.md)

## Paquete

Autenticación de personal: sesión, cookies, refresco rotativo con detección de reúso

## Criterio de aceptación

Reusar un refresco invalida toda la familia

## Resolución (resumen)

**Resolución (C03, 2026-09-20).** Sesión de personal de punta a punta: `auth.session.{login,refresh,logout}` (`apps/api/src/modules/auth/`).

- **Contraseña verificada contra Supabase Auth (ADR-004), detrás de un puerto.** `StaffAuthProvider` (`packages/domain/src/ports/staffAuth.ts`) es el primer puerto realmente implementado del proyecto (los de `docs/domain-contracts.md` §2 — fiscal, pagos — siguen sin adaptador). […]

Verificado con un test de integración contra Postgres y Redis reales (Testcontainers, `apps/api/src/modules/auth/auth.integration.test.ts`, 12 casos): login con credenciales correctas/incorrectas (mismo mensaje genérico, `docs/security-spec.md` §5.1), rotación, reúso presentado a […]

**Hallazgo — `@joda/domain` tampoco tenía `main`/`types`/`exports`.** Mismo hallazgo que WP-C01 hizo para `@joda/contracts` arriba: C03 es el primer import real de `@joda/domain` desde otro paquete (`apps/api` — `StaffAuthProvider`, `decideRefreshOutcome`, `Result`). A diferencia de […]

_Texto completo (4 nota(s)): `git show 0eb6316:docs/backlog.md`, líneas 716–727._
