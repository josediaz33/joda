# WP-E22 — Listados: buscar, filtrar y stock mínimo

**Estado:** ☐ pendiente · **Bloque:** E · **Depende de:** E06, C27 · **Nivel:** NORMAL · [Índice](../backlog.md)

## Paquete

Hoy el inventario muestra una variante por vez, el catálogo filtra solo por tipo y estado, y la lista de ventas solo por estado ([paridad](../paridad-v2.md)).

## Criterio de aceptación

- **Buscar por nombre o marca** sin distinguir acentos (RF-CAT-10) en catálogo, inventario y al elegir producto en un pedido.
- **Listado de inventario** con todas las variantes: stock, precio, resumen (productos, unidades selladas, stock bajo) y filtros por tipo, familia olfativa y categoría.
- **Alerta de stock mínimo** (RF-INV-11): el inicio ([WP-E15](cerrados/WP-E15.md)) ya lee `min_stock_alert` y avisa; falta mostrarla en el listado y sumar el **campo de stock mínimo al formulario de variante** (hoy solo se carga por la API).
- Costo del lote o promedio y margen por producto, solo para quien puede ver costos.
- Asignar categorías a **varios productos a la vez** y archivar un producto desde la pantalla (`catalog.product.archive` no tiene botón).
- Ventas filtradas por mes y por cliente.

Si hace falta migración o toca la lectura de costos, el WP pasa a CRÍTICO.

## Preguntas abiertas

- ¿El `vendedor` ve la cantidad en stock en el admin?
