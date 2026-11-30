# WP-C03c — Auth: verifyMfaChallenge puede deshacer un logout…

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C03, C04 · [Índice](../backlog.md)

## Paquete

Auth: `verifyMfaChallenge` puede deshacer un `logout` intercalado y dejar la sesión satisfecha en Redis (**CRÍTICO**)

## Criterio de aceptación

**CRÍTICO (auth + concurrencia).** `verifyMfaChallenge` (`mfaService.ts`) confirma `mfa_verified_at` y después cachea la sesión como `satisfied` en Redis (15 min) sin revalidar `revoked_at`: `markSessionMfaVerified` hace `UPDATE … WHERE id`. Un `auth.session.logout` intercalado entre la confirmación y el cacheo queda deshecho: la sesión revocada conserva `staff-session:<id>` satisfecho y `resolveRequestSession` confía en ese caché. Lo mitigan `has_permission` ligado a la sesión (0019) y la cookie borrada, pero es la hipótesis del síntoma «tras recargar, sigue mostrando la sesión» que WP-M24 no reproduce. Criterio: la carrera no es solo entre el commit y el cacheo de `verifyMfaChallenge` (`mfaService.ts:184/196`): la ventana arranca al resolver la sesión (incluye el `delay` del guard de fuerza bruta, hasta 5 s, y el UPDATE de `repository.ts:230`, que no mira `revoked_at`). El mismo patrón check → transacción → `set` de Redis está en 4 sitios: `verifyMfaChallenge`, `confirmMfaEnrollment` (`mfaService.ts:140`), `refresh` (`service.ts:247`) y el camino lento de `resolveRequestSession` (`service.ts:420`). «Revalidar antes de cachear» es check-then-set y no cierra la carrera; el cierre sólido: set → releer `revoked_at` → borrar la clave si está revocada (el logout hace commit del revoke y luego borra). Aplicarlo en los 4 sitios, con prueba de concurrencia con compuerta determinista entre el set y la relectura. Solo `apps/api`; hallado en la revisión de #117.
