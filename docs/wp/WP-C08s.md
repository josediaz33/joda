# WP-C08s — Pulido de la guarda de «a no» de WP-C08h

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C08h · [Índice](../backlog.md)

## Paquete

Pulido de la guarda de «a no» de WP-C08h: hallazgos no bloqueantes de la ronda post-merge de #97

## Criterio de aceptación

(1) `lockLotsOfVariant` y `countSerializedUnitsOfVariant` (C08d) y sus hermanas en plural (`lockLotsOfVariants`, `countSerializedUnitsOfVariants`) son SQL duplicado que puede divergir: que la de una variante delegue en la de varias con `[id]`. (2) Ninguna prueba cubre el orden ascendente con varios lotes ni la sola sentencia: sacar el `ORDER BY` de `lockLotsOfVariants` no rompe nada; falta una prueba con dos o más lotes que fije el orden. (3) El mensaje de commit y el comentario de C08h dicen «reutiliza» el mecanismo de C08d, y lo que hay es una función hermana nueva. Mismo estado que C08d
