# WP-C26 — CSRF de doble envío en mutaciones del admin

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C03, C04 · [Índice](../backlog.md)

## Paquete

CSRF de doble envío en mutaciones del admin

## Criterio de aceptación

La API valida un token de doble envío en las mutaciones del admin y conserva cookies `SameSite`; pruebas de integración rechazan token ausente o distinto. Implementar en una sesión de Claude (`docs/security-spec.md` §5).
