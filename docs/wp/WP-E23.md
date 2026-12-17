# WP-E23 — Decants: calculadora de costos, insumos e historial

**Estado:** ☐ pendiente · **Bloque:** E · **Depende de:** E07, B11g · **Nivel:** CRÍTICO · [Índice](../backlog.md)

## Paquete

La pantalla de fraccionamiento nueva es la cola de órdenes. El v2 además calcula costos y muestra los insumos.

## Criterio de aceptación

Piso del v2 (`src/pages/Decants.tsx`, `Supply`, `DecantBatch`):

- **Calculadora:** por perfume abierto, costo por ml y costo, precio, ganancia y cuántos salen de cada tamaño (3, 5, 10, 30 ml), con el insumo incluido.
- **Insumos (frascos):** stock, costo, mínimo y alerta; la compra entra por recepción ([WP-E09b](WP-E09b.md)) y se paga con [WP-T05](cerrados/WP-T05.md).
- **Lista de insumos (BOM) en el admin:** `catalog.bom.*` existe y no tiene pantalla.
- **Historial de producción** con búsqueda por perfume, tamaño y mes (con WP-C13h para los nombres).
- Costos solo para quien puede verlos.

La producción para stock es [WP-C13b](WP-C13b.md); el v2 permite además editar y borrar una producción (aquí: cancelar o revertir, sin editar el ledger).

## Preguntas abiertas

- ¿La calculadora usa el costo del lote abierto o un promedio?
