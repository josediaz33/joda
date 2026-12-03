# WP-C21i — El disponible excluye los lotes que no se venden

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C21d · [Índice](../backlog.md)

## Paquete

Que `v_stock_available` y `v_catalog_variants` no cuenten el saldo de un lote en `quarantine`, `damaged` o `depleted`

## Criterio de aceptación

Las dos vistas suman `inventory_balances` de todos los lotes sin mirar `inventory_lots.status`: el saldo de un lote en cuarentena o dañado cuenta como disponible en el admin, las reservas y el catálogo público. WP-C21d cerró la entrada por la devolución (una anulación ya no repone un lote que no se vende), pero no el caso general. **Criterio:** `available` descuenta el saldo de los lotes que no están `available` u `open_for_decant` (la regla exacta, con José), en las dos vistas y con el invariante 66 ampliado; una reserva ya tomada sobre un lote que pasa a cuarentena queda a decidir. Relacionado con WP-C13j (B2: un ajuste positivo sobre un lote `depleted`).
