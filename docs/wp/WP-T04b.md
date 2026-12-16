# WP-T04b — Paginar los movimientos de la caja

**Estado:** ☐ pendiente · **Bloque:** T · **Depende de:** T04 · **Nivel:** NORMAL · [Índice](../backlog.md)

## Paquete

`accounting.cashbox.current` y `accounting.cashbox.byId` devuelven la sesión con TODOS sus movimientos, sin paginar (hallazgo de C22 que WP-T04 dejó sin hacer: es una API de lectura sin dinero nuevo). Con los cobros entrando solos, una caja junta cientos de filas por día.

## Criterio de aceptación

- Los movimientos de la sesión van paginados (cursor) o resumidos por categoría, y la pantalla Caja (`apps/admin/src/routes/CashBox.tsx`) los pide por páginas; el efectivo esperado y el resumen por categoría no dependen de la página.
- El contrato `currentCashSessionOutput` y el de `byId` cambian a la vez que el admin: desplegar API y admin juntos.
- Sin cambios en la base.
