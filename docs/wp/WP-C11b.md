# WP-C11b — Módulo inventario: alta de lote sellado por ajuste

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C11 · [Índice](../backlog.md)

## Paquete

Módulo inventario: alta de lote sellado por ajuste (corrige una apertura errónea)

## Criterio de aceptación

Caso borde 22 de `docs/domain-rules.md`: una apertura registrada por error no se revierte reabriendo el lote (RN-LOT-03: es terminal); se corrige con dos ajustes con motivo obligatorio, uno que da de baja el granel y otro que da de alta un lote sellado nuevo. Hoy `inventory.adjustment.create` exige un lote que ya existe, así que ese alta no tiene endpoint. **Sin decidir, a resolver antes de tomarlo:** el permiso (el mapeo de B11 manda "ajuste y saldo de apertura → `inventory.stock:adjust`", que sería el candidato) y de dónde sale el costo del lote nuevo (declarado, o el del granel dado de baja). Con el test del caso 22
