# WP-C20d — RLS de unposted_events y posting_rules; regla deposit.refunded

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C20 · [Índice](../backlog.md)

## Paquete

RLS de unposted_events y posting_rules; regla deposit.refunded

## Criterio de aceptación

`unposted_events` y `posting_rules` solo tienen la política de tenant (`tenant_access` con `true`, 0014): cualquier staff del tenant, sin permiso contable, lee y escribe la bandeja de eventos y las plantillas de posteo. Desde C20 la API escribe ahí los hechos de las señas (quien las registra es el vendedor). Políticas por comando con permiso (lectura `accounting.journal:read`; la escritura de eventos por quien dispara el hecho, a definir con WP-H02), sin romper la escritura de la API desde los módulos de negocio, y su invariante. Además, sembrar la regla `deposit.refunded` (hoy un evento de devolución queda `rule_missing`) y revisar `deposit.applied`, cuya plantilla acredita `1.1.02.001` (RN-CTB-04 solo documenta la de recepción). Se coordina con WP-H01/H02.
