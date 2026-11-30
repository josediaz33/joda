# WP-C13h — inventory.decant.list: producto, variante y venta de…

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C13 · [Índice](../backlog.md)

## Paquete

`inventory.decant.list`: producto, variante y venta de cada orden

## Criterio de aceptación

Agregar a la orden de la cola, solo en el esquema admin: `productName`, `variantSku`, `saleOrderCode`. Criterio: el contrato los exige (`.strict()`), un test de claves prohibidas confirma que no salen costos, y una prueba de integración los verifica contra Postgres real. WP-E07 hoy muestra tamaño y lote (el lote abierto no trae `lot_code`).
