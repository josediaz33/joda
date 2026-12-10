# WP-E19 — CRM de clientes

**Estado:** ☐ pendiente · **Bloque:** E · **Depende de:** E08e · **Nivel:** CRÍTICO · [Índice](../backlog.md)

## Paquete

La ficha de clientes. [WP-E08e](WP-E08e.md) cubre el alta y la corrección desde el pedido; hoy solo existe `sales.customer.search`.

## Criterio de aceptación

Piso del v2 (`src/pages/Clientes.tsx`, `Customer`):

- Listado con búsqueda por nombre, teléfono o CI/RUC; totales (clientes, facturación, pedidos activos).
- Ficha: CI/RUC, teléfono, **dirección** (`customer_addresses`) y **notas internas** (hoy no hay columna: requiere migración); total gastado, última compra, historial de ventas y pedidos en curso. La ganancia por venta, solo con `sales.cogs:read`.
- **Etiqueta de envío imprimible** (PDF o impresión) con destinatario y remitente ([WP-E25](WP-E25.md)).
- No crear duplicados: el v2 reconoce al cliente por teléfono o nombre al cargar un pedido o presupuesto.
- Datos personales: permisos en la base (ver WP-B25) y auditoría.

## Preguntas abiertas

- ¿Quién lee la ficha completa y quién la edita?
- ¿Se unifican duplicados migrados del v2 (ventas con nombre sin cliente)?
