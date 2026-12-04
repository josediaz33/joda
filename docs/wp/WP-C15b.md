# WP-C15b — Reabrir o renegociar una orden de compra enviada

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C15 · [Índice](../backlog.md)

## Paquete

Qué hacer cuando cambia el precio o la cantidad de una orden ya enviada, ahora que están congelados

## Criterio de aceptación

**Pendiente de decisión de José sobre reabrir o renegociar.** Desde `0050` (WP-C15, decisión provisional) el precio y la cantidad pedida de una línea no cambian fuera de `draft`. Falta decidir si una orden enviada se puede renegociar (con qué permiso, qué estado, qué rastro) o se cancela y se rehace. **Nota:** los gastos de la recepción (flete, despacho, otros) no guardan moneda propia: se interpretan en la moneda de la orden (RN-DIN-04 dependería de `purchase_orders.currency`), así que renegociar la moneda de una orden tendría que tocar esto. **CRÍTICO:** toca RLS y dinero.
