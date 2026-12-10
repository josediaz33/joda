# WP-C24c — Invitar a una persona por correo

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C24 · [Índice](../backlog.md)

## Paquete

Invitar a una persona por correo

## Criterio de aceptación

`settings.user.create` (WP-C24) vincula una identidad que ya existe en el proveedor de acceso, porque la API solo tiene la clave pública. Invitar por correo exige crear la identidad con la clave de servicio del proveedor: un secreto nuevo en el runtime. **Decisión de José antes de empezar** (secretos, `docs/security-spec.md` §8). Criterio: `settings.user.invite` crea la identidad, el registro y manda el enlace; sin la clave configurada, el procedimiento no se monta.
