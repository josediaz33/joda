# WP-C13f — Fraccionamiento: consumir un insumo de varios lotes

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C13, A06 · [Índice](../backlog.md)

## Paquete

Fraccionamiento: consumir un insumo de varios lotes

## Criterio de aceptación

Hoy un insumo sale de UN lote (`BomLotSnapshot` es uno por componente) y se rechaza con `CONFLICT_BOM_COMPONENT_SPLIT_ACROSS_LOTS` si ninguno lo cubre solo aunque la suma alcance, también si es opcional. Repartir con `allocateFromLots` (A06) según la política de la variante, con una capa de costo por lote: `executeDecant` tiene que aceptar varios lotes por componente (cambio de `packages/domain`)
