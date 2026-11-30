# WP-C21c — Anulación: asientos, señas aplicadas y cobro

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C21, C20, C22 · [Índice](../backlog.md)

## Paquete

Anulación de una venta: reversión de sus asientos contables, devolución de las señas aplicadas y reembolso del cobro

## Criterio de aceptación

Hoy `sales.order.refund` revierte solo el inventario y responde 409 `CONFLICT_REFUND_HAS_ACCOUNTING_EFFECTS` si el pedido tiene asientos (`journal_entries.source_type = 'sale_order'`) o aplicaciones de seña (`customer_deposit_applications`), porque no los sabe deshacer (decisión provisional de C21; hoy nada de la API los escribe). Cuando existan el módulo de señas (C20), el motor de posteo y el de pagos (C22, ADR-020): la anulación revierte los asientos (un asiento de reversión contabilizado que cuadra, `journal_entries_single_reversal`, RN-CTB-06), devuelve la seña aplicada a disponible (RN-SEN, caso 15 de la tabla de casos borde) y deja registrado el reembolso del cobro. **Criterio:** una venta con asiento y seña aplicada se anula en una sola transacción; el balance de comprobación sigue en cero y el inventario vuelve por reversión como en C21.
