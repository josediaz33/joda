# WP-B11c — Permisos de escritura sobre roles y permisos

**Estado:** ☑ hecho · **Bloque:** B · **Depende de:** B11 · [Índice](../../backlog.md)

## Paquete

Permisos de escritura sobre roles y permisos

## Criterio de aceptación

`role_permissions` y `staff_user_roles` exigen `settings.user:write` en INSERT, UPDATE y DELETE. Hoy solo exigen tenant: quien ejecuta SQL como `joda_api`, o un endpoint de gestión de roles con un error en la capa 2, se asigna un permiso y escribe en las cinco tablas de B11 en la misma transacción. Un error de capa 2 en ese endpoint anularía B11 entero. **Va antes de WP-C24.** Mismo patrón que B11 (una política por comando, nunca `FOR ALL`; el par de lectura es `settings.user:read`), con la operación real de cada rol como `joda_api` en `write_permissions.test.ts` y el invariante que lo verifique. Ojo: `has_permission` es `SECURITY DEFINER` y lee estas tablas para resolver permisos: la política no puede romper esa lectura. **Pregunta abierta para José:** `roles` también está en solo tenant. Como vendedor, `DELETE FROM app.roles WHERE code = 'deposito'` borró la fila y, por la cascada (que no evalúa RLS), las `role_permissions` del rol. ¿Entra `roles` en este WP? No está decidido. Hallazgo de la revisión cruzada de B11 (2026-10-01); **decidido por José el 2026-10-01**. **Ampliado el 2026-10-02 (decisión de José, a partir de la revisión cruzada de este WP):** `REVOKE INSERT, UPDATE, DELETE ON app.permissions FROM joda_api`, con invariante, y los permisos de los roles `is_system` no se modifican en tiempo de ejecución (`role_permissions` de un rol de sistema no admite INSERT, UPDATE ni DELETE por `joda_api`; se cambian por el seed)

## Resolución (resumen)

**Resolución (B11c, 2026-10-01; ampliada el 2026-10-02 con la revisión cruzada).** `0033_write_permissions_roles.sql`. La pregunta abierta de la fila la decidió José: `roles` entra, y los roles `is_system` no se borran ni se renombran, por nadie.

- **Escritura.** En `roles`, `role_permissions` y `staff_user_roles`, INSERT, UPDATE y DELETE exigen `settings.user:write`, una política por comando (nunca `FOR ALL`). `tenant_isolation` sigue combinándose con AND: tenant Y permiso. La tabla vive en `docs/security-spec.md` §3.1.

_Texto completo (2 nota(s)): `git show 0eb6316:docs/backlog.md`, líneas 474–486._

## Ver también

- La nota de [WP-B11b](WP-B11b.md) también menciona a este WP.
