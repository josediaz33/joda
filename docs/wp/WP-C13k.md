# WP-C13k — Cascada de órdenes: segunda sonda NOWAIT y ruido de C13d

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C13c · [Índice](../backlog.md)

## Paquete

Cascada de órdenes: segunda sonda NOWAIT y ruido de C13d

## Criterio de aceptación

**Nivel: CRÍTICO** en su parte de bloqueos (orden de `FOR UPDATE` entre pedido, variantes y órdenes); los puntos de C13d son de dominio y API y se revisan con el mismo PR.

Origen: revisión de #127 (C13c, baja BAJA-5) y de #128 (C13d); C13e (#129) en el mismo circuito.

1. **BAJA-5 de C13c.** La sonda NOWAIT de la cascada de cancelar una orden no detecta el orden inverso: variantes del pedido primero y las de las órdenes después. Agregar una segunda sonda para ese orden y una prueba de concurrencia que falle si los dos caminos toman los locks en orden distinto. Orden ascendente de `lot_id` según `.claude/rules/api.md`.
2. ~~`publicDecantAvailabilitySchema` no tiene consumidor.~~ **Resuelto por decisión de José (2026-12-02): se mantiene tal cual** (no se elimina ni se cambia). Su consumidor es el storefront: **WP-G05** (selector de variante, disponibilidad como estado), que expondrá el procedimiento público o la vista que lo alimente. Sin código en este punto.
3. `getDecantAvailability` lanza `Error` plano si `size_ml` es null. Hoy es inalcanzable: convertirlo en error tipado o dejarlo con una prueba que lo documente.
4. El filtro `perUnit > 0` del BOM difiere entre el plan y la disponibilidad. Usar el mismo filtro en ambos lados, con una prueba que lo fije.

## Decisiones y notas

- El punto 2 está resuelto (decisión de José, 2026-12-02). **El WP sigue abierto por los puntos 1, 3 y 4, que son código** (bloqueos y dominio): no se cierra hasta que se implementen.
- Los puntos 3 y 4 son de dominio (`packages/domain`): cobertura 100% del módulo.
