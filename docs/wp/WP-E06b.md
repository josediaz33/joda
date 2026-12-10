# WP-E06b — Inventario en el admin: listado de lotes por variante y…

**Estado:** ☐ pendiente · **Bloque:** E · **Depende de:** E06, C27, C15 · [Índice](../backlog.md)

## Paquete

Inventario en el admin: listado de lotes por variante y apertura real en el humo

## Criterio de aceptación

Con `inventory.lot.list` (WP-C27), la pantalla de saldos lista los lotes de la variante (estado, saldo, unidad) con enlace al lote, y el campo «Ir a un lote por su identificador» pasa a ser secundario; el frasco de la cola de fraccionamiento (E07) enlaza a su lote. Con la recepción por API (WP-C15), el humo abre un frasco que él mismo recibe (hoy llega solo hasta la confirmación). Pruebas de componente y humo `--repeat-each=30`.

**Paridad con el v2 ([matriz](../paridad-v2.md), compuerta de WP-F02):** el v2 muestra los lotes de cada producto con su costo y permite editarlos o borrarlos; aquí se corrigen con un ajuste, nunca editando el ledger.
