# WP-M11 — Paridad entre permisos de contratos y seed

**Estado:** ☑ hecho · **Bloque:** C · **Depende de:** C05, E04 · [Índice](../../backlog.md)

## Paquete

Paridad entre permisos de contratos y seed

## Criterio de aceptación

Un test contra Postgres sembrado compara en ambas direcciones los códigos de `packages/contracts/src/security/permissions.ts` con `permissions` del seed; falla si falta uno en cualquiera de los lados, antes de que `auth.session.current` deje al admin sin cargar. Se planeó como sesión de Claude por tocar `packages/db`; quedó en `apps/api` y no toca `packages/db` (ver la resolución).

## Resolución (resumen)

**Resolución (M11, 2026-10-01).** `apps/api/src/modules/auth/permissionsParity.integration.test.ts`: contra un Postgres sembrado (Testcontainers, con las migraciones y el seed reales), compara en ambas direcciones los códigos de `permissionCode` (`packages/contracts/src/security/permissions.ts`) […]

_Texto completo (1 nota(s)): `git show 0eb6316:docs/backlog.md`, líneas 704–704._
