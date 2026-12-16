# WP-C21c — Anulación: asientos, señas, cobro y documento fiscal

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C21, C20, T04, H01, C23 · [Índice](../backlog.md)

## Paquete

Anulación de una venta: reversión de sus asientos contables, devolución de las señas aplicadas, reembolso del cobro y nota de crédito del documento fiscal

## Criterio de aceptación

Hoy `sales.order.refund` revierte solo el inventario y responde 409 `CONFLICT_REFUND_HAS_ACCOUNTING_EFFECTS` si el pedido tiene asientos (`journal_entries.source_type = 'sale_order'`), aplicaciones de seña (`customer_deposit_applications`), cobros que no fallaron (`payments`) o documentos fiscales emitidos (`fiscal_documents` en cola, enviado, aprobado o contingencia), porque no los sabe deshacer (decisión provisional de C21; hoy nada de la API los escribe). Cuando existan el módulo de señas (C20), el motor de posteo y el de pagos (C22, ADR-020): la anulación revierte los asientos (un asiento de reversión contabilizado que cuadra, `journal_entries_single_reversal`, RN-CTB-06), devuelve la seña aplicada a disponible (RN-SEN, caso 15 de la tabla de casos borde), registra el reembolso del cobro y **emite la nota de crédito que referencia el documento fiscal** (RN-FIS-01: una nota de crédito referencia obligatoriamente el documento que rectifica; depende del WP fiscal, C23, y del grupo SIFEN del RUC, pendiente de José). **Criterio:** una venta con asiento, seña aplicada, cobro y documento fiscal se anula en una sola transacción; el balance de comprobación sigue en cero y el inventario vuelve por reversión como en C21.

**Nota (Bloque T, 2026-12-10):** el reembolso del cobro (el egreso de la cuenta) lo hace [WP-T04](cerrados/WP-T04.md); aquí quedan los asientos, las señas aplicadas y la nota de crédito.
