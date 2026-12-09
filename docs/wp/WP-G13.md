# WP-G13 — Webhooks idempotentes con verificación de firma y monto

**Estado:** ☐ pendiente · **Bloque:** G · **Depende de:** G12, C06 · [Índice](../backlog.md)

## Paquete

Webhooks idempotentes con verificación de firma y monto

## Criterio de aceptación

RF-ECO-07, RF-ECO-08; evento duplicado no reprocesa. **Un webhook que registre una seña (hallazgo de WP-B11):** `has_permission` exige sesión de staff, así que un contexto `system` no escribe en `customer_deposits` ni en las otras cuatro tablas sensibles. Hace falta un camino definido antes de implementarlo (política propia o función `SECURITY DEFINER` acotada), WP-C20 (señas) lo dejó a propósito para este WP: **lo decide G13**, con la verificación de firma y monto del evento. **Ampliado por WP-B11d:** lo mismo vale para los movimientos `sale` que genera la confirmación del pago (RN-VTA-02: el inventario se consume al confirmarse) y para el UPDATE de `sale_orders` que la acompaña. La política del ledger exige `sales.order:write` y un contexto `system` no lo tiene; INSERT y UPDATE de `sale_orders` y sus tablas hijas siguen por tenant justamente hasta definir ese camino

**Nota de WP-C26 (CSRF):** la API exige el token de doble envío (`X-CSRF-Token` igual a la cookie `__Host-joda_csrf`) en TODA petición que no sea `GET`/`HEAD`/`OPTIONS`, también fuera de `/trpc` (gancho `preParsing` de `buildServer`, `apps/api/src/modules/auth/csrf.ts`). Un webhook del proveedor de pago no puede mandarlo, así que necesita una excepción **explícita por configuración de ruta** (una marca en la ruta que el gancho lee, nunca una lista de URLs ni un prefijo), con su prueba: la ruta exceptuada acepta sin token y cualquier otra sigue rechazando.
