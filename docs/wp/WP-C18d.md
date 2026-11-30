# WP-C18d — v_stock_available cuenta el saldo de lotes que no se…

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C18b · [Índice](../backlog.md)

## Paquete

`v_stock_available` cuenta el saldo de lotes que no se pueden vender (cuarentena, dañado)

## Criterio de aceptación

Hallazgo de WP-C18b. El disponible (RN-RES-03) suma `inventory_balances` sin mirar el estado del lote (0004, 0022): un lote en `quarantine` o `damaged` infla el disponible, y una reserva puede prometer lo que la confirmación (RN-LOT-05, solo lotes `available`) no puede entregar. También lo lee `v_catalog_variants` (`in_stock`). Decidir si el disponible excluye esos estados y ajustar las dos fórmulas (el invariante 66 las compara).
