# WP-C04b — Segundo factor: anti-replay del TOTP

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C04 · [Índice](../backlog.md)

## Paquete

Segundo factor: anti-replay del TOTP (cada código sirve una sola vez)

## Criterio de aceptación

`verifyMfaChallenge` solo comprueba `computeValidTotpCodes(...).includes(code)` (ventana ±1 paso): el mismo código sirve para varias sesiones dentro de sus 90 s, y el humo (`currentTotp`, `e2e/helpers/login.ts`) se apoya en eso. Criterio (RFC 6238 §5.2): guardar por usuario el último contador usado y rechazar uno menor o igual, también en `confirmEnroll`; ajustar `currentTotp` y `apiAs` del humo (esperar a la ventana siguiente si el código ya se usó) y el runbook. Si el contador va en una columna es migración (carril DB); en Redis, no. Actualizarlo atómicamente (compare-and-set: `UPDATE … WHERE last_counter < $n`, o `SET NX` en Redis); si no, dos verificaciones simultáneas con el mismo código pasan las dos. Solo `apps/api` y el humo; hallado en la revisión de #117.
