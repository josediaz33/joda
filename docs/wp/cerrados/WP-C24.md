# WP-C24 — Módulo seguridad: administración de usuarios y roles

**Estado:** ☑ hecho · **Bloque:** C · **Depende de:** C05, B11c, B20 · [Índice](../../backlog.md)

## Paquete

Módulo seguridad: administración de usuarios y roles

## Criterio de aceptación

RF-SEG-03, RF-SEG-06; revocación efectiva en menos de 2 min. **Permisos de escritura sobre lo sensible (hallazgo de WP-B11):** asignar a un rol un permiso de escritura sobre `suppliers`, `purchase_orders`, `inventory_lots`, `chart_of_accounts`, `customer_deposits` o `sourcing_scenarios` (WP-B11b) exige asignarle también el de lectura de su par (`market.supplier:read`, `market.purchase_order:read`, `inventory.stock:read`, `accounting.journal:read`, `accounting.deposit:read`, `market.sourcing:read`), salvo la excepción registrada del depósito (`:receive` sin `market.purchase_order:read`, abierta hasta WP-C15). Con RLS, escribir sin leer falla en silencio (un `INSERT ... RETURNING` se rechaza con 42501 y un `UPDATE ... WHERE` afecta cero filas). La base no lo impide: el invariante 94 solo mira los roles sembrados. Lo impide la administración de roles. Los pares están en `docs/security-spec.md` §3.1 y en el invariante 94; con un test que intente asignar el permiso de escritura solo y falle. **La regla del último dueño (WP-B11c, decidido por José el 2026-10-02):** nadie se quita el rol de dueño si es el único que lo tiene en el tenant. La base protege el rol (no se borra, no se renombra, sus permisos no se tocan desde la API) pero no la asignación: quien tiene `settings.user:write` puede borrar la fila de `staff_user_roles` del dueño. Criterio: un test que intente quitar el rol de dueño al único dueño y falle, también si lo intenta él mismo. Y el endpoint traduce a un mensaje el `23514` de tocar un rol de sistema y el `42501` de escribir sus permisos Y el par de WP-B11f: `market.purchase_order:write` → `inventory.stock:read` (`return_out`), con la excepción deliberada del vendedor (`sales.order:write` sin lectura); y la traducción del `42501` de escribir sin leer, hoy un 500

## Resolución (resumen)

**Resolución (C24, 2026-12-09, `0055` y `0056`; https://github.com/josediaz33/joda/pull/157).** Administración de usuarios y roles en `settings.*` (API) y `/usuarios` y `/roles` (admin), con el humo `e2e/specs/usuarios.spec.ts`.

- **Pares de lectura y escritura:** `PERMISSION_READ_PAIRS` (`packages/domain/src/security/permissionPairs.ts`, también incluye `market.purchase_order:write` → `inventory.stock:read`); crear o editar un rol con una escritura sin su lectura responde 400 `VALIDATION_PERMISSION_PAIR`. Las dos excepciones (recibir y vender) valen también para roles personalizados. Los permisos de B11g no tienen par.
- **Último dueño en la base (`0056`, `guard_last_owner`):** candado por tenant + recuento en sentencia nueva; resuelve la carrera de dos bajas concurrentes (prueba con dos conexiones como `joda_api`) y falla cerrado en REPEATABLE READ. Cubre quitar el rol, moverlo y desactivar; un dueño inactivo no cuenta. La API traduce el 23514 a 409.
- **Sesiones:** desactivar revoca sus sesiones (`user_deactivated`, `0055`) y borra caché de sesión y de permisos; `guard_session_active_user` impide que un login concurrente cree una sesión después de la baja. Cambiar roles o permisos de un rol borra el caché de permisos: efecto en la petición siguiente (techo 60 s sin Redis).
- **Errores:** 23514 de rol de sistema → 409 `CONFLICT_SYSTEM_ROLE`; el 42501 de escribir sin leer (que Prisma entrega sin código) → 403 en vez de 500.
- Invariantes 278 a 285 (285 en total) y 5 mutaciones detectadas (candado, AFTER, `is_active` del recuento, guarda de sesión, invalidación del caché). 7 decisiones en `docs/decisiones/WP-C24.md`.
- Fuera de alcance, como WP: C24b (escritura de `staff_users` por permiso), C24c (invitar por correo), C24d (una sesión revocada no revive).

**PRs:** https://github.com/josediaz33/joda/pull/157
