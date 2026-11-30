# WP-C18a — Reservas: la variante de una reserva es la de su lote y…

**Estado:** ☑ hecho · **Bloque:** C · **Depende de:** C12, B08c · [Índice](../../backlog.md)

## Paquete

Reservas: la variante de una reserva es la de su lote y la de su unidad serializada

## Criterio de aceptación

**Resuelto en `0040_stock_reservation_lot_unit_variant.sql` (PR #113, 2026-10-29).** `serialized_units` recibe `UNIQUE (id, variant_id, tenant_id)` y las dos FK de `stock_reservations` pasan a compuestas, `(lot_id, variant_id, tenant_id)` y `(serial_unit_id, variant_id, tenant_id)`, con el mismo nombre y `ON DELETE RESTRICT`: la variante de una reserva es la de su lote y la de su unidad (RN-RES-06, RN-SER-04). Con `lot_id` o `serial_unit_id` nulos no verifica nada: la reserva es por variante por defecto. Invariantes 150 a 158: del 150 al 157 corren como `joda_api` bajo contexto de tenant, y el 158 como superusuario a propósito (no hay política de DELETE); verificados rompiendo la migración: sin ella fallan solo el 150, el 151, el 156 y el 157; el 152 y el 153 son controles positivos (rojos con `lot_id NOT NULL`), el 154 y el 155 son de regresión (la FK de 0023 ya rechazaba el cruce de tenants) y el 158 solo se pone rojo con `ON DELETE CASCADE` o `SET NULL`. El comportamiento con la conexión real de `joda_api`, en `rls_isolation.test.ts`. La migración no falla con filas coherentes (la del smoke) y rechaza una incoherente, con el nombre de la FK, sin dejar nada a medias. Qué quedó para C18b y por qué: «Decisiones (C18)».

**PRs:** #113

## Ver también

- La nota de [WP-C18](WP-C18.md) también menciona a este WP.
