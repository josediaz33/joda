# WP-E09b — Admin: alta de proveedores y de órdenes de compra manuales

**Estado:** ☐ pendiente · **Bloque:** E · **Depende de:** E09 · [Índice](../backlog.md)

## Paquete

Pantallas para crear y editar proveedores (`market.supplier.create`/`update`) y para crear una orden de compra a mano (`market.purchaseOrder.create`) y borrar un borrador sin historial (`remove`).

## Criterio de aceptación

Hoy (WP-E09) una orden nace solo de un escenario de sourcing y los proveedores solo se cargan por la API. Formularios con `createSupplierInput`, `updateSupplierInput` y `createPurchaseOrderInput` de `packages/contracts`; variante elegida por nombre o SKU (no por id); importes en unidades mayores con `parseMinorText` y `formatMoneyMinor`; acciones ocultas sin `market.supplier:write` o `market.purchase_order:write`; 409 `CONFLICT_PURCHASE_ORDER_CODE`, `CONFLICT_PURCHASE_ORDER_HISTORY` y `CONFLICT_PURCHASE_ORDER_HAS_ORIGIN` en español; humo e2e reejecutable.

**Paridad con el v2 ([matriz](../paridad-v2.md), compuerta de WP-F02):** el v2 además ingresa stock suelto o un lote de envío de varios productos (proveedor, moneda, cotización y flete) sin una orden previa, edita un pedido pendiente (hoy `market.purchaseOrder` no tiene `update`: se borra el borrador y se rehace, o se agrega) y guarda el sitio web, el plazo de pago y los días de entrega del proveedor (`suppliers` no tiene sitio web). El camino nuevo es orden más recepción: tiene que poder recorrerse entero desde la pantalla. Los pagos son de [WP-T05](cerrados/WP-T05.md).
