# WP-C24g — Tope de escalada de C24 en la base

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C24 · [Índice](../backlog.md)

## Paquete

Llevar a la base el tope de escalada de WP-C24. **Nivel CRÍTICO** (permisos y RLS): migración nueva, carril DB.

## Criterio de aceptación

Hallazgo de la auditoría de cierre del Bloque 4. El tope vive solo en la capa de servicio (`assertActorHolds` y `assertActorIsOwner`, `apps/api/src/modules/settings/service.ts`). La base exige `settings.user:write` para escribir `roles`, `role_permissions` y `staff_user_roles` (`0033`) y conserva al último dueño (`0056`), pero no limita **qué** se concede: quien tiene ese permiso sin ser dueño puede, con SQL como `joda_api`, asignarse el rol `owner` o fabricar un rol con todos los permisos (`docs/security-spec.md` §3.1).

La base impone las reglas que hoy impone el servicio (`docs/decisiones/WP-C24.md`): nadie concede a través de un rol un permiso que no tiene (agregar permisos a un rol, asignar un rol o reactivar a un usuario), y solo un dueño asigna el rol de dueño, o asigna, quita o desactiva a un dueño. Con invariantes y pruebas de comportamiento como `joda_api` de cada camino (rechazado y permitido), sin romper el seed, el ETL ni el alta de un tenant, y sin quitar el tope del servicio (da el mensaje en español).

La reactivación y la baja escriben `staff_users`, cuya escritura sigue por tenant: coordinar con WP-C24b.
