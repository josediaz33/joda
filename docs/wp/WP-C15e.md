# WP-C15e — Recepción: el proveedor entrega de menos

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C15 · [Índice](../backlog.md)

## Paquete

Cerrar una orden `partially_received` que no se va a completar

## Criterio de aceptación

Hoy una orden con recepciones parciales solo pasa a `received` si se recibe todo lo pedido. **Criterio:** una transición explícita (con permiso, motivo y rastro) que cierre la orden con lo recibido, y el efecto sobre lo pendiente y sobre la cuenta del proveedor. Decisión de negocio de José (RN-EST-01).
