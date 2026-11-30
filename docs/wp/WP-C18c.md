# WP-C18c — Inserts de varias variantes sin el orden de la FK

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C18b · [Índice](../backlog.md)

## Paquete

Inserts de varias variantes sin el orden de la FK: líneas de órdenes de compra, escenarios de sourcing y BOM

## Criterio de aceptación

Hallazgo de WP-C18b (RN-RES-07, «La trampa»). Una sentencia que inserta filas de varias variantes toma los `FOR KEY SHARE` de la FK en el orden de las filas, y contra un `FOR UPDATE` ascendente sobre las variantes (reservar, abrir, ejecutar) se interbloquea. `sales.order.create` ya los toma antes (`shareLockVariantsAscending`); falta `market` (líneas de OC), sourcing y el BOM. **Si José acepta `FOR NO KEY UPDATE` para la variante (`VARIANT_LOCK_MODE`, una línea), este WP se cierra solo**: es la propuesta de C18b.
