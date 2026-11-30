# WP-C17c — Pulido de ventas: bajas no bloqueantes de la revisión…

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C17 · [Índice](../backlog.md)

## Paquete

Pulido de ventas: bajas no bloqueantes de la revisión de #101

## Criterio de aceptación

(1) `P2025` del DELETE se traduce a 403 y `api-conventions.md` §4.4 dice 404: fijar una regla para todos los módulos (compras hace igual). (2) (criterio: la misma regla de §8.4 para todos los módulos, dicha en `api-conventions.md`) Un id ajeno o inexistente de la entrada responde 400 `VALIDATION_*_UNAVAILABLE` y §8.4 dice 404 (compras igual). (3) (criterio: decidir una vez si el estado va por verbos de dominio o por `transition`, y que compras y ventas lo sigan) `sales.order.transition` con `toStatus` es el cambio de estado genérico que §2 desaconseja frente a verbos de dominio (`confirm`, `cancel`); compras tiene el mismo precedente. (4) El código `VTA-AAAA-NNNN` es el máximo más uno: borrar el último borrador deja su número libre y la bitácora guarda dos pedidos con el mismo código; un contador propio pide una migración (carril DB). (5) `create` sin `Idempotency-Key`: un reintento por tiempo de espera crea dos borradores. (6) Cancelar desde `awaiting_payment` no mira señas aplicadas ni pagos en curso (ningún código los crea todavía): C20 y G13 tienen que decidir qué pasa con ellos al cancelar un pedido. (7) La fila de C19 no lleva su traspaso porque no cabe sin reformatear toda la tabla: `awaiting_payment → paid` es de C19, que revalida la unidad serializada; ver «Resolución (C17)». (8) Sin prueba: la rama de `updateOrderStatus` en falso y el 404 de una sesión sin ningún permiso `sales.order:*`.
