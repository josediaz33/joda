# WP-C20 — Módulo ventas: señas y aplicación

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C17, A09 · [Índice](../backlog.md)

## Paquete

Módulo ventas: señas y aplicación

## Criterio de aceptación

RF-VTA-07, RF-VTA-08. **Dos cosas que WP-B11 dejó para este WP:** (1) quién autoriza la devolución de una seña (`customer_deposits.refunded_pyg`): el catálogo no dice si es `accounting.deposit:write` ("registrar y aplicar") o `sales.order:refund`; la capa 1 acepta el UPDATE con `deposit:write`, así que lo decide la capa 2, y hay que decidirlo acá. (2) Las audiencias `system` y `customer` no escriben en `customer_deposits` (`has_permission` exige sesión de staff): un webhook que registre una seña necesita un camino definido, política propia o función `SECURITY DEFINER` acotada, y no está resuelto. Se decide junto con WP-G13 **Desde C17:** un borrador con seña enganchada no se borra (`CONFLICT_ORDER_HAS_DEPOSIT`); desvincular la seña es de este WP.
