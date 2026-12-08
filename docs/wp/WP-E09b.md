# WP-E09b — Admin: alta de proveedores y de órdenes de compra manuales

**Estado:** ☐ pendiente · **Bloque:** E · **Depende de:** E09 · [Índice](../backlog.md)

## Paquete

Pantallas para crear y editar proveedores (`market.supplier.create`/`update`) y para crear una orden de compra a mano (`market.purchaseOrder.create`) y borrar un borrador sin historial (`remove`).

## Criterio de aceptación

Hoy (WP-E09) una orden nace solo de un escenario de sourcing y los proveedores solo se cargan por la API. Formularios con `createSupplierInput`, `updateSupplierInput` y `createPurchaseOrderInput` de `packages/contracts`; variante elegida por nombre o SKU (no por id); importes en unidades mayores con `parseMinorText` y `formatMoneyMinor`; acciones ocultas sin `market.supplier:write` o `market.purchase_order:write`; 409 `CONFLICT_PURCHASE_ORDER_CODE`, `CONFLICT_PURCHASE_ORDER_HISTORY` y `CONFLICT_PURCHASE_ORDER_HAS_ORIGIN` en español; humo e2e reejecutable.
