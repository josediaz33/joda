# WP-C30 — Presupuestos y su PDF

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C17, E08e · **Nivel:** CRÍTICO · [Índice](../backlog.md)

## Paquete

Presupuestos para clientes: base (requiere migración), API y pantalla. No existe nada en el sistema nuevo ([paridad](../paridad-v2.md)).

## Criterio de aceptación

Piso del v2 (`src/pages/Presupuestos.tsx`, `Budget` y `BudgetItem`):

- Alta, edición y borrado; estados borrador, enviado, aceptado y rechazado; número correlativo y «válido hasta».
- Líneas: sellado, tester, decant, parcial (ml libres) y **personalizada** (texto, sin producto); cantidad, precio editable, descuento por línea y descuento global; notas.
- Marca **mayorista** con descuento base, y **carga ágil** de varios productos a la vez.
- Línea **sobre pedido** con costo estimado.
- **Análisis de rentabilidad** (costo, margen) solo interno: nunca en el PDF ni para quien no tiene `sales.cogs:read`.
- **PDF** con logo y datos del negocio ([WP-E25](WP-E25.md)), con precios netos y totales.
- Un presupuesto aceptado **se convierte en pedido** (una sola vez, con el vínculo visible); las líneas sobre pedido generan un escenario de sourcing para ese cliente.
- Dinero en `bigint`, redondeo del dominio, IVA incluido.

## Preguntas abiertas

- ¿El `vendedor` puede crear presupuestos y dar descuentos? ¿Con tope?
- ¿Un presupuesto enviado o aceptado se puede seguir editando (el v2 sí)?
- ¿El precio del presupuesto se respeta al convertirlo si cambió el de la variante? (depende de [WP-C33](WP-C33.md))
- ¿Un presupuesto vencido se puede convertir?
