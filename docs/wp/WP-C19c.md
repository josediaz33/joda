# WP-C19c — Venta de una variante con política manual

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C19 · [Índice](../backlog.md)

## Paquete

Venta de una variante con política `manual`: quién elige el lote

## Criterio de aceptación

La confirmación rechaza con 409 `CONFLICT_ALLOCATION_NEEDS_LOT_CHOICE` una línea común de política `manual` (RN-LOT-05: «el operador elige el lote»), porque la línea no lleva lote (`docs/decisiones-provisionales.md`, C19). **Pregunta para José:** ¿lo trae la línea al crear el pedido o lo elige quien confirma? Elegirlo exige verlo, y el vendedor no lee lotes: haría falta una lectura acotada como `list_sale_allocation_lots`. **Criterio de aceptación (cuando José decida):** una línea de variante `manual` con su lote elegido confirma consumiendo exactamente ese lote y su costo; sin lote elegido sigue rechazando con 409; y el vendedor, sin `inventory.stock:read`, elige o confirma sin leer costos de lote (prueba como `joda_api`).
