# WP-G11 — Checkout con reserva y vencimiento visible

**Estado:** ☐ pendiente · **Bloque:** G · **Depende de:** G09, C18b · [Índice](../backlog.md)

## Paquete

Checkout con reserva y vencimiento visible

## Criterio de aceptación

RF-ECO-04; conflicto de stock con mensaje recuperable (RN-RES-05) **Pregunta para José (C17):** qué tasa de IVA lleva el envío; `priceSaleOrder` no lo incluye.

**Nota de WP-C26 (CSRF):** la API exige el token de doble envío (`X-CSRF-Token` igual a la cookie `__Host-joda_csrf`) en TODA petición que no sea `GET`/`HEAD`/`OPTIONS`, también fuera de `/trpc` (gancho `preParsing` de `buildServer`, `apps/api/src/modules/auth/csrf.ts`). Si el checkout del storefront escribe en la API desde el navegador del cliente con otro origen o sin leer esa cookie, ese camino no puede mandarlo, así que necesita una excepción **explícita por configuración de ruta** (una marca en la ruta que el gancho lee, nunca una lista de URLs ni un prefijo), con su prueba: la ruta exceptuada acepta sin token y cualquier otra sigue rechazando.
