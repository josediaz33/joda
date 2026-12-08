# WP-C20d — RLS de unposted_events y posting_rules; regla deposit.refunded

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C20 · [Índice](../backlog.md)

## Paquete

RLS de unposted_events y posting_rules; regla deposit.refunded

## Criterio de aceptación

`unposted_events` y `posting_rules` solo tienen la política de tenant (`tenant_access` con `true`, 0014): cualquier staff del tenant, sin permiso contable, lee y escribe la bandeja de eventos y las plantillas de posteo. Desde C20 la API escribe ahí los hechos de las señas (quien las registra es el vendedor). Políticas por comando con permiso (lectura `accounting.journal:read`; la escritura de eventos por quien dispara el hecho, a definir con WP-H02), sin romper la escritura de la API desde los módulos de negocio, y su invariante. Además, sembrar la regla `deposit.refunded` (hoy un evento de devolución queda `rule_missing`) y revisar `deposit.applied`, cuya plantilla acredita `1.1.02.001` (RN-CTB-04 solo documenta la de recepción). Se coordina con WP-H01/H02.

**Notas de la revisión de C20.** (1) Un rol sin ningún `accounting.deposit:*` recibe 404 en `sales.deposit.*`, y uno con `accounting.deposit:read` pero sin `:write` recibe 403 al escribir (§9.2: el módulo es `accounting.deposit`); `sales.deposit.refund` declara `sales.order:refund`, así que un rol con solo `accounting.deposit:*` recibe 404 y no 403: decidir si es lo que se quiere. _Decidido por José (2026-12-02): se acepta el 403; ver `docs/api-conventions.md` §9.2 y WP-C20g (d)._ (2) `trg_so_no_exit_with_deposits` es una decisión provisional puesta en un disparador (cancelar/anular con señas aplicadas): revertirla es una migración nueva que lo reemplace (WP-C20c/C21c), y el ETL de pedidos viejos (WP-D07) debe cargarlos ya en su estado final, porque el disparador solo mira el cambio de estado.

**Nota de WP-B11g (2026-12-08, `0053`):** la LECTURA de `unposted_events` ya exige `accounting.journal:read` (la bandeja trae costos: `receipt.posted`), y la API escribe ahí sin `RETURNING` (`createMany`). Queda para este WP la escritura con permiso (INSERT, UPDATE y DELETE siguen por tenant) y `posting_rules`.
