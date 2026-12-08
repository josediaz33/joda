# WP-C08s — Pulido de la guarda de «a no» de WP-C08h

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C08h · [Índice](../backlog.md)

## Paquete

Pulido de la guarda de «a no» de WP-C08h: hallazgos no bloqueantes de la ronda post-merge de #97

## Criterio de aceptación

(1) `lockLotsOfVariant` y `countSerializedUnitsOfVariant` (C08d) y sus hermanas en plural (`lockLotsOfVariants`, `countSerializedUnitsOfVariants`) son SQL duplicado que puede divergir: que la de una variante delegue en la de varias con `[id]`. (2) Ninguna prueba cubre el orden ascendente con varios lotes ni la sola sentencia: sacar el `ORDER BY` de `lockLotsOfVariants` no rompe nada; falta una prueba con dos o más lotes que fije el orden. (3) El mensaje del commit de C08h dice «reutiliza» el mecanismo de C08d, y lo que hay es una función hermana nueva; no hay un comentario de código con esa frase (WP-C08t), así que no hay nada que corregir en el repo: queda como nota. Mismo estado que C08d

## Nivel

**CRÍTICO** (registrado el 2026-12-08, [#144](https://github.com/josediaz33/joda/pull/144)). Quedó fuera del pulido liviano del catálogo porque los ítems (1) y (2) tocan el bloqueo de lotes y su orden (concurrencia). El ítem (3) ya quedó aclarado en WP-C08t: es solo el mensaje del commit y no hay nada que corregir en el repo.
