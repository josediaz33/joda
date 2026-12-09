# WP-G12 — Adaptador de pago con checkout hospedado

**Estado:** ☐ pendiente · **Bloque:** G · **Depende de:** G11 · [Índice](../backlog.md)

## Paquete

Adaptador de pago con checkout hospedado

## Criterio de aceptación

RF-ECO-05; el número de tarjeta no toca el sistema

**Nota de WP-C26 (CSRF):** la API exige el token de doble envío (`X-CSRF-Token` igual a la cookie `__Host-joda_csrf`) en TODA petición que no sea `GET`/`HEAD`/`OPTIONS`, también fuera de `/trpc` (gancho `preParsing` de `buildServer`, `apps/api/src/modules/auth/csrf.ts`). El retorno o la notificación del proveedor de pago, si llega como `POST` a la API, no puede mandarlo, así que necesita una excepción **explícita por configuración de ruta** (una marca en la ruta que el gancho lee, nunca una lista de URLs ni un prefijo), con su prueba: la ruta exceptuada acepta sin token y cualquier otra sigue rechazando.
