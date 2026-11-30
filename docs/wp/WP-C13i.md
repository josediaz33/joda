# WP-C13i — Venta cobrada cuya orden de fraccionamiento se cancela

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C13c · [Índice](../backlog.md)

## Paquete

Qué pasa con una venta cobrada (`paid`) cuando se cancela la orden de fraccionamiento de una de sus líneas

## Criterio de aceptación

Hallazgo de la revisión de #127 (M-2). `inventory.decant.cancel` no mira el estado de la venta (decisión restrictiva de WP-C13c: no se cambió el comportamiento): una venta `paid` cuya orden se cancela queda `paid` con la línea sin cumplir y sin orden activa. Se puede replanificar la línea (`inventory.decant.plan`) o anular la venta (`sales.order.refund`), pero nada avisa que falta. **(a)** Una vista o alerta de ventas cobradas con una línea de decant bajo pedido sin orden activa (sin orden no cancelada), para que el depósito o el dueño la vean. **(b) A decidir por José:** cancelar la orden de una venta `paid` ¿exige un permiso más fuerte (por ejemplo `sales.order:refund`), dispara la anulación de la venta, o dispara la replanificación? Verificable: una prueba de integración por la política elegida y otra de la vista o la alerta.
