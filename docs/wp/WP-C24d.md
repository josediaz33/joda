# WP-C24d — Una sesión revocada no vuelve a vivir

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C24 · [Índice](../backlog.md)

## Paquete

Una sesión revocada no vuelve a vivir

## Criterio de aceptación

`staff_sessions` acepta un UPDATE que deja `revoked_at` en NULL (con el CHECK de motivo también en NULL): quien puede escribir la tabla revive una sesión revocada por una baja. Trigger de invariante que rechaza pasar de revocada a no revocada, con su prueba en `invariants.sql`. Hallazgo de WP-C24. Migración nueva: carril DB.
