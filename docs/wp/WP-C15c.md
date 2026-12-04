# WP-C15c — Recepción: prorrateo por volumen

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C15 · [Índice](../backlog.md)

## Paquete

Habilitar `by_volume` en el reparto del flete de una recepción

## Criterio de aceptación

La línea de la orden no guarda volumen, así que `by_volume` no está en `freightMethod` (decisión provisional de C15). **Criterio:** volumen por variante (o por línea), `by_volume` en el contrato y el servicio, y el caso en las pruebas de `costReceipt` y de integración.
