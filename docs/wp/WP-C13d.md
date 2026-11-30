# WP-C13d — Disponibilidad de una variante bajo pedido por API

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C13, A07 · [Índice](../backlog.md)

## Paquete

Disponibilidad de una variante bajo pedido por API (RF-FRA-08)

## Criterio de aceptación

Sobre `decantAvailability` de A07 (RN-FRA-06: granel 114,65 ml, decant de 10 ml al 2 %, 99 viales, 99 atomizadores y 199 etiquetas dan 11). MVP: antes del corte. **Decidir al tomarlo qué es «granel disponible»:** `plan` exige UN frasco que alcance solo, así que sumar todos los frascos abiertos sobreestima. Los insumos cuentan solo los lotes en `available`
