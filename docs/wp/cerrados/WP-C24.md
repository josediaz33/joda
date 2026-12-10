# WP-C24 — Módulo seguridad: administración de usuarios y roles

**Estado:** ☑ hecho · **Bloque:** C · **Depende de:** C05, B11c, B20 · [Índice](../../backlog.md)

## Paquete

Módulo seguridad: administración de usuarios y roles

## Criterio de aceptación

RF-SEG-03, RF-SEG-06; revocación efectiva en menos de 2 min. **Permisos de escritura sobre lo sensible (hallazgo de WP-B11):** asignar a un rol un permiso de escritura sobre `suppliers`, `purchase_orders`, `inventory_lots`, `chart_of_accounts`, `customer_deposits` o `sourcing_scenarios` (WP-B11b) exige asignarle también el de lectura de su par (`market.supplier:read`, `market.purchase_order:read`, `inventory.stock:read`, `accounting.journal:read`, `accounting.deposit:read`, `market.sourcing:read`), salvo la excepción registrada del depósito (`:receive` sin `market.purchase_order:read`, abierta hasta WP-C15). Con RLS, escribir sin leer falla en silencio (un `INSERT ... RETURNING` se rechaza con 42501 y un `UPDATE ... WHERE` afecta cero filas). La base no lo impide: el invariante 94 solo mira los roles sembrados. Lo impide la administración de roles. Los pares están en `docs/security-spec.md` §3.1 y en el invariante 94; con un test que intente asignar el permiso de escritura solo y falle. **La regla del último dueño (WP-B11c, decidido por José el 2026-10-02):** nadie se quita el rol de dueño si es el único que lo tiene en el tenant. La base protege el rol (no se borra, no se renombra, sus permisos no se tocan desde la API) pero no la asignación: quien tiene `settings.user:write` puede borrar la fila de `staff_user_roles` del dueño. Criterio: un test que intente quitar el rol de dueño al único dueño y falle, también si lo intenta él mismo. Y el endpoint traduce a un mensaje el `23514` de tocar un rol de sistema y el `42501` de escribir sus permisos Y el par de WP-B11f: `market.purchase_order:write` → `inventory.stock:read` (`return_out`), con la excepción deliberada del vendedor (`sales.order:write` sin lectura); y la traducción del `42501` de escribir sin leer, hoy un 500

## Resolución (resumen)

**Resolución (C24, 2026-12-09, `0055` y `0056`; https://github.com/josediaz33/joda/pull/157).** Administración de usuarios y roles en `settings.*` (API) y `/usuarios` y `/roles` (admin), con el humo `e2e/specs/usuarios.spec.ts`.

- **Pares de lectura y escritura:** `PERMISSION_READ_PAIRS` (`packages/domain/src/security/permissionPairs.ts`; incluye `market.purchase_order:write` → `inventory.stock:read` y la caja de C22); una escritura sin su lectura responde 400 `VALIDATION_PERMISSION_PAIR`. Las dos excepciones valen también para roles personalizados.
- **Último dueño en la base (`guard_last_owner`):** candado por tenant y recuento en sentencia nueva; resiste dos bajas concurrentes (dos conexiones como `joda_api`), falla cerrado en REPEATABLE READ; un dueño inactivo no cuenta. La API lo traduce a 409.
- **Sesiones:** desactivar revoca sesiones (`user_deactivated`, `0055`) y borra los cachés; repetir la baja repara un borrado fallido; cada vencimiento del caché de permisos (60 s) revalida sesión viva y usuario activo. `guard_session_active_user` (`FOR SHARE`) cierra la carrera login contra baja (prueba con dos conexiones).
- **Tope de lo que se concede:** nadie concede permisos que no tiene (tampoco al reactivar) y solo un dueño toca a otro dueño (capa de servicio, con los permisos de la sesión); la pantalla de roles advierte que `settings.user:write` equivale a ser dueño.
- **Errores:** 23514 de rol de sistema → 409; todo 42501 → 403 en español (antes 500); con el mismo correo en dos tenants entra la fila del `auth_subject` verificado.
- Invariantes 295 a 302 (302 en total). Mutaciones detectadas: candado, AFTER, `is_active` del recuento, guarda de sesión, caché, `FOR SHARE` y el tope. 10 decisiones en `docs/decisiones/WP-C24.md`.
- Fuera de alcance, como WP: C24b (escritura de `staff_users` por permiso), C24c (invitar por correo), C24d (una sesión revocada no revive), C24e (correo único global), C24f (paridad pares y políticas).

**PRs:** https://github.com/josediaz33/joda/pull/157
