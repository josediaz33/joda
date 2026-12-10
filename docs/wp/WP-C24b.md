# WP-C24b — La escritura de staff_users exige settings.user:write

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C24 · [Índice](../backlog.md)

## Paquete

La escritura de staff_users exige settings.user:write

## Criterio de aceptación

`staff_users` conserva la política `tenant_access` de 0010 (`FOR ALL`, `true`): cualquier sesión de personal del tenant puede, con SQL como `joda_api`, desactivar o reactivar a otro, cambiar un `auth_subject` o crear usuarios, sin `settings.user:write`. Las rutas de `settings.*` lo exigen en la capa 2, pero la base no. Política por comando: INSERT y DELETE exigen `settings.user:write`; UPDATE exige `settings.user:write` o ser la fila propia solo en las columnas del segundo factor y `last_login_at` (la inscripción del segundo factor y el login escriben la propia). Hallazgo de WP-C24. Migración nueva: carril DB, con invariantes y la prueba del flujo de inscripción como `joda_api`.
