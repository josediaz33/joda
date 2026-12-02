# WP-C13k — Cascada de órdenes: segunda sonda NOWAIT y ruido de C13d

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C13c · [Índice](../backlog.md)

## Paquete

Cascada de órdenes: segunda sonda NOWAIT y ruido de C13d

## Criterio de aceptación

**Nivel: CRÍTICO** en su parte de bloqueos (orden de `FOR UPDATE` entre pedido, variantes y órdenes); los puntos de C13d son de dominio y API y se revisan con el mismo PR.

Origen: revisión de #127 (C13c, baja BAJA-5) y de #128 (C13d); C13e (#129) en el mismo circuito.

1. **BAJA-5 de C13c.** La sonda NOWAIT de la cascada de cancelar una orden no detecta el orden inverso: variantes del pedido primero y las de las órdenes después. Agregar una segunda sonda para ese orden y una prueba de concurrencia que falle si los dos caminos toman los locks en orden distinto. Orden ascendente de `lot_id` según `.claude/rules/api.md`.
2. `publicDecantAvailabilitySchema` no tiene consumidor. Decidir si lo consume `v_catalog_*` (WP de base con su decisión) o se quita. **Decisión pendiente, no la toma el mecánico.**
3. `getDecantAvailability` lanza `Error` plano si `size_ml` es null. Hoy es inalcanzable: convertirlo en error tipado o dejarlo con una prueba que lo documente.
4. El filtro `perUnit > 0` del BOM difiere entre el plan y la disponibilidad. Usar el mismo filtro en ambos lados, con una prueba que lo fije.

## Decisiones y notas

- El punto 2 no se resuelve aquí sin la decisión de José.
- Los puntos 3 y 4 son de dominio (`packages/domain`): cobertura 100% del módulo.
