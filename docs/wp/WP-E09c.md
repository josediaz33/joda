# WP-E09c — Sourcing: elegir la variante por nombre y borrar escenarios

**Estado:** ☐ pendiente · **Bloque:** E · **Depende de:** E09 · [Índice](../backlog.md)

## Paquete

En `apps/admin/src/routes/Sourcing.tsx` la variante de cada línea se escribe como id (WP-C16) y la lista de guardados la muestra como referencia corta. Reemplazarlo por un selector de producto y variante (como el de inventario) y mostrar el SKU; sumar «Borrar» para un escenario no convertido (`market.sourcing.remove`, 409 `CONFLICT_SCENARIO_CONVERTED`).

## Criterio de aceptación

Ningún campo pide un id a mano; la unidad (`unit`/`ml`) sale de la variante en vez de elegirse; borrar pide confirmación, se oculta sin `market.sourcing:write` y para un escenario convertido; humo e2e de sourcing sin leer ids de la API para llenar el formulario.

**Paridad con el v2 ([matriz](../paridad-v2.md), compuerta de WP-F02):** el v2 compara en una misma solicitud las cotizaciones de varios proveedores (precio por línea, flete y cotización de cada uno, costo puesto y margen), admite líneas de texto libre y marca el destino (stock o un cliente). Hoy hay un escenario por proveedor y sus líneas exigen una variante.
