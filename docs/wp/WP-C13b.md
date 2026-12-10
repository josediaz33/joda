# WP-C13b — Fraccionamiento para stock

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C13 · [Índice](../backlog.md)

## Paquete

Fraccionamiento para stock: producir decants por anticipado (RF-FRA-10, P2)

## Criterio de aceptación

Una variante de decant `stocked` se produce sin venta (`saleOrderId` opcional solo para ella): ejecutar consume granel, merma e insumos y genera un lote propio de la variante decant con el movimiento `decant_yield`, que RN-FRA-03 no cubre. El costo del lote es el COGS de la ejecución. P2: fuera del MVP

**Paridad con el v2 ([matriz](../paridad-v2.md), compuerta de WP-F02):** el v2 tiene «Producir lote» (decants para stock), así que el «fuera del MVP» de arriba no vale para el corte.
