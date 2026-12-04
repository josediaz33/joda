# WP-C18c — Inserts de varias variantes sin el orden de la FK

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C18b · [Índice](../backlog.md)

## Paquete

Inserts de varias variantes sin el orden de la FK: BOM (las líneas de órdenes de compra y los escenarios de sourcing ya están protegidos, WP-C16b)

## Criterio de aceptación

Hallazgo de WP-C18b (RN-RES-07, «La trampa»). Una sentencia que inserta filas de varias variantes toma los `FOR KEY SHARE` de la FK en el orden de las filas, y contra un `FOR UPDATE` ascendente sobre las variantes (reservar, abrir, ejecutar) se interbloquea. `sales.order.create` ya los toma antes (`shareLockVariantsAscending`); las líneas de OC (`createOrderInTx`) y los escenarios de sourcing ya lo toman desde WP-C16b; falta el BOM. **Si José acepta `FOR NO KEY UPDATE` para la variante (`VARIANT_LOCK_MODE`, una línea), este WP se cierra solo**: es la propuesta de C18b.

**Patrón de WP-C15 (ronda 2, 2026-12-04):** una operación que toma una entidad con `FOR UPDATE` y después las variantes se interbloquea con quien inserta una fila que referencia a esa entidad después de tomar las variantes (el borrador de una recepción: variantes `KEY SHARE`, después la FK de la orden). Contabilizar una recepción toma la orden y sus líneas con `FOR NO KEY UPDATE`, no `FOR UPDATE`: solo cambia columnas que no son clave, no choca con el `KEY SHARE` de las FK, y dos contabilizaciones de la misma orden (y `transitionOrder`) se siguen excluyendo. Revisar con ese criterio los demás caminos que toman la entidad con `FOR UPDATE` y después las variantes.
