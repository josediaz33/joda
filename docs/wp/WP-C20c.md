# WP-C20c — Revertir la aplicación de una seña

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C20, T04, H01 · [Índice](../backlog.md)

## Paquete

Revertir la aplicación de una seña

## Criterio de aceptación

Hoy aplicar una seña es firme: no hay UPDATE ni DELETE sobre `customer_deposit_applications` (0044) y un pedido con señas aplicadas no se cancela (409 `CONFLICT_ORDER_HAS_DEPOSIT_APPLICATIONS`). Hace falta deshacer una aplicación (RN-SEN, caso borde 15): el saldo vuelve a la seña (`applied_pyg` baja; el constraint diferido de 0044 lo ata a las aplicaciones que queden), con su evento contable inverso, auditoría, `Idempotency-Key` y permiso a decidir (por lo menos `accounting.deposit:write`). Con eso, **cancelar** un pedido con señas las libera en la misma transacción y WP-C21c las revierte al anular una venta cobrada. Decidir el mecanismo (columna `reversed_at` sobre la aplicación, o una fila inversa) en una migración nueva; no se editan las políticas por fuera de ella.

**Paridad con el v2 ([matriz](../paridad-v2.md), compuerta de WP-F02):** el v2 borra una seña registrada por error aunque el pedido ya la tenga. **Pregunta abierta:** este WP depende de H01 (motor de posteo, Bloque H); ¿el corte espera a H01 o se revierte la aplicación sin asiento y H01 lo completa después?
