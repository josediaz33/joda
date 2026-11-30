# WP-C04 — Segundo factor obligatorio para personal

**Estado:** ☑ hecho · **Bloque:** C · **Depende de:** C03 · [Índice](../../backlog.md)

## Paquete

Segundo factor obligatorio para personal

## Criterio de aceptación

Usuario sin inscribir solo accede a la pantalla de inscripción

## Resolución (resumen)

**Resolución (C04, 2026-09-21).** TOTP obligatorio para personal, sobre la sesión de WP-C03: `auth.mfa.{enroll,confirmEnroll,verify}` (`apps/api/src/modules/auth/`).

- **Decisión de alcance, consultada antes de escribir código.** El criterio de aceptación y `docs/security-spec.md` §4.3 solo describían el caso "sin inscribir". Se preguntó explícitamente si un usuario YA inscripto necesitaba satisfacer el desafío TOTP en cada sesión nueva (si no, el segundo factor dejaría de tener efecto después de la primera inscripción) — respuesta: sí, con desafío en cada login. […]

Verificado con un test de integración nuevo (Testcontainers, `apps/api/src/modules/auth/mfa.integration.test.ts`, 12 casos): login sin inscribir nace en `pending_enrollment` y bloquea `example.ping`; `auth.session.refresh`/`logout` siguen funcionando con la inscripción pendiente; […]

_Texto completo (3 nota(s)): `git show 0eb6316:docs/backlog.md`, líneas 733–743._
