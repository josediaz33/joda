# WP-B11l — El vendedor sin el costo de list_sale_allocation_lots

**Estado:** ☐ pendiente · **Bloque:** B · **Depende de:** B11g · [Índice](../backlog.md)

## Paquete

`app.list_sale_allocation_lots` no le devuelve el costo de los lotes al vendedor

## Criterio de aceptación

Hallazgo de la revisión de WP-B11g (#150, 2026-12-08). `app.list_sale_allocation_lots` (`0042`, SECURITY DEFINER, exige `sales.order:write`) devuelve `unit_landed_cost_pyg` de cada lote que el vendedor puede consumir, y la API lo usa para costear el movimiento `sale` y su capa (`listSaleAllocationLots` en `apps/api/src/modules/inventory/repository.ts`). SECURITY DEFINER no evalúa RLS: con la credencial de `joda_api` y la sesión del vendedor, un cliente SQL lee el costo de lote que `0037` le cierra en `inventory_lots`.

No se cerró en B11g porque sacar el costo de la función exige costear el movimiento `sale` sin que la sesión lo lea (p. ej. una función SECURITY DEFINER que escriba el movimiento y su capa con el costo del lote, con el redondeo de `app.round_pyg()` espejo de `packages/domain/src/shared/money.ts`), y eso toca la confirmación de la venta y el COGS.

Criterio: la función (o su reemplazo) no devuelve columnas de costo; la confirmación sigue escribiendo el movimiento, la capa y el COGS iguales que hoy (pruebas de `confirm.integration.test.ts` y `v_balance_drift` en cero); el invariante 277 queda sin excepciones (se quita `list_sale_allocation_lots.unit_landed_cost_pyg` de su lista) y se retira la fila correspondiente de `docs/decisiones/WP-B11g.md`. CRÍTICO: costos, permisos y concurrencia.

**A decidir por José:** si este WP es compuerta de WP-F02 (el corte a producción).
