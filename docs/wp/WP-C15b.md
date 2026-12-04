# WP-C15b — Congelar precio y cantidad de una orden enviada

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C15 · [Índice](../backlog.md)

## Paquete

Cerrar el UPDATE abierto de `purchase_order_lines` desde que la orden sale de `draft`

## Criterio de aceptación

Hoy la base permite el UPDATE de precio y cantidad de una línea en cualquier estado, porque la recepción escribe `qty_received`. **Decisión de José pendiente:** si el precio o la cantidad pedida se pueden cambiar tras enviar. **Criterio:** un disparador de columnas que, fuera de `draft`, solo deje cambiar `qty_received` (y el precio solo con una regla de negocio dicha), con su invariante y el caso de la recepción. **CRÍTICO:** toca RLS y dinero.
