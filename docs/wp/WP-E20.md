# WP-E20 — Facturación manual y libro de ventas en Excel

**Estado:** ☐ pendiente · **Bloque:** E · **Depende de:** C23 · **Nivel:** CRÍTICO · [Índice](../backlog.md)

## Paquete

Anotar la factura emitida por fuera y entregarle al contador el libro de ventas. [WP-C23](WP-C23.md) pone los documentos fiscales en la API; falta la pantalla y la exportación. No reemplaza a WP-H06 (libros IVA desde la contabilidad).

## Criterio de aceptación

Piso del v2 (`src/components/ventas/AsientosContables.tsx` y `src/lib/libroVentasXlsx.ts`):

- Por mes (o todas): fecha, N° de factura, N° de venta, CI/RUC, nombre o razón social, detalle, forma de pago, gravada 10 %, IVA 10 % y total, con totales del período y aviso de ventas sin CI/RUC.
- Editar N° de factura, CI/RUC y nombre **de esa venta**, sin tocar la ficha del cliente.
- **Exportar a .xlsx** editable: fórmulas de IVA y gravada, totales con `SUBTOTAL`, filtro, encabezado fijo y apaisado.
- IVA incluido (total/11, total/21) desde el dominio; con tasas distintas del 10 %, una columna por tasa.
- Permisos `fiscal.document:*`; la exportación no incluye costos.

## Preguntas abiertas

- ¿Un número de factura ya registrado se puede corregir (el v2 sí) o se anula y se carga otro?
- ¿Las ventas anuladas aparecen en el libro?
- ¿El grupo SIFEN del RUC cambia el alcance? (pendiente 1 de `AGENTS.md`)
