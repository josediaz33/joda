# WP-C13e — Residuo no recuperable al agotar un frasco

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C13, A07 · [Índice](../backlog.md)

## Paquete

Residuo no recuperable al agotar un frasco (RF-FRA-09, RN-LOT-04)

## Criterio de aceptación

Cuando el saldo del granel llega al umbral `unusable_residue_ml` del producto, dar de baja el fondo completo como `waste`, con su capa de costo, y cerrar el lote (`depleted`), sobre `evaluateUnusableResidue` de A07. MVP: antes del corte. Sin esto, cada frasco deja un faltante fantasma en el inventario
