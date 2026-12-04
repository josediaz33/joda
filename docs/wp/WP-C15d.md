# WP-C15d — Recepción: editar el borrador y código generado

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C15 · [Índice](../backlog.md)

## Paquete

Editar cantidades y seriales de un borrador sin cancelarlo, y generar el código de la recepción en el servidor

## Criterio de aceptación

Hoy un borrador se cancela y se recrea, y el código lo pone el cliente (decisiones provisionales de C15). **Criterio:** `market.receipt.updateDraft` (`:receive`, solo en `draft`) y una secuencia por tenant para el código; sin cambiar la inmutabilidad de `posted`.
