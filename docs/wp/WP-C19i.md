# WP-C19i — Revisar la guarda `paid` de ejecutar un decant cuando exista paid → preparing

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C19g · [Índice](../backlog.md)

## Paquete

Revisar la guarda `paid` de ejecutar un decant cuando exista la transición `paid → preparing`

## Criterio de aceptación

WP-C19g hizo que `inventory.decant.execute` exija el pedido en `paid` (RN-FRA-03; `executeWorkOrder`, comparación `saleStatus !== "paid"`). Hoy ningún camino de la API lleva un pedido más allá de `paid`, pero el pedido sigue `draft → awaiting_payment → paid → preparing → ready → shipped → delivered` (RN-EST-02, ADR-010: el vial se llena después del cobro). **Cuando se implemente la transición `paid → preparing` (preparación y despacho, RF-VTA-13), decidir con José si un decant se ejecuta también con `preparing` y `ready`** (lo natural: es cuando el depósito arma el pedido) y ajustar la condición, `RN-FRA-03` y la fila C19g de `docs/decisiones-provisionales.md`. Sin esa revisión, el depósito no podría ejecutar el decant de un pedido ya en preparación. Verificable: una prueba por cada estado que se acepte y por cada uno que se rechace (`cancelled`, `refunded`).
