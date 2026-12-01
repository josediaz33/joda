# WP-C19f — Confirmación: consultas en bucle, timeouts y humo…

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C19, E07c · [Índice](../backlog.md)

## Paquete

Confirmación: consultas en bucle, timeouts y humo acumulado

## Criterio de aceptación

Revisión de #118 (B6, B8). (1) Consultas dentro de bucles: 2 INSERT por capa, `listPlanLots` por componente del BOM (`decant/service.ts`), `listDecantVariantIds` por variante; el timeout de transacción de Prisma es de 5 s por defecto y `P2028` (timeout) y `40P01` (interbloqueo) no se mapean a un error de la API (preexistente). Agrupar y mapear. (2) El humo e2e deja un pedido `awaiting_payment` por corrida que no se cancela (C13c), y `drainSmokeDecantOrders` filtra por igualdad exacta de `notes`: los pedidos de otra versión del texto quedan colgados. Filtrar por prefijo y cancelar al existir C13c (WP-E07e).

**Sumado por la revisión de #127 (WP-C13c):** `cancelLockedWorkOrders` (`decant/service.ts`) también consulta en un bucle: por cada orden, las variantes de sus reservas y la liberación (`releaseReservationsOf`, que vuelve a leerlas). Es una orden por línea de venta, así que el bucle es corto, pero entra en la misma medición de timeouts.
