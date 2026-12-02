# WP-B18d — Prueba del SELECT de decant_work_orders por audiencia y sesión

**Estado:** ☐ pendiente · **Bloque:** B · **Depende de:** B18c · [Índice](../backlog.md)

## Paquete

Prueba del SELECT de decant_work_orders por audiencia y sesión

## Criterio de aceptación

**Nivel: CRÍTICO** (RLS y permisos).

Origen: revisión de #131 (PR de B18c).

La prueba del invariante 231 solo cubre la audiencia `customer`. Agregar las audiencias `system`, vacía y `Staff` (con el mismo rigor que `customer`), cada una con su resultado esperado en el `SELECT` de `decant_work_orders`. Además, el `SELECT` depende de la audiencia pero no de una sesión viva: agregar la prueba que lo demuestre (una sesión cerrada o sin `app.user_id` no lee filas), y que falle si la condición se quita.

## Decisiones y notas

- Solo pruebas: si una prueba nueva deja ver un fallo de la política, el hallazgo va a un WP de corrección aparte, no se arregla aquí sin revisión.
- Los invariantes existentes siguen pasando (`pnpm db:test`).
