# WP-C20 — Módulo ventas: señas y aplicación

**Estado:** ☑ hecho · **Bloque:** C · **Depende de:** C17, A09 · [Índice](../../backlog.md)

## Paquete

Módulo ventas: señas y aplicación

## Criterio de aceptación

RF-VTA-07, RF-VTA-08. **Dos cosas que WP-B11 dejó para este WP:** (1) quién autoriza la devolución de una seña (`customer_deposits.refunded_pyg`): el catálogo no dice si es `accounting.deposit:write` ("registrar y aplicar") o `sales.order:refund`; la capa 1 acepta el UPDATE con `deposit:write`, así que lo decide la capa 2, y hay que decidirlo acá. (2) Las audiencias `system` y `customer` no escriben en `customer_deposits` (`has_permission` exige sesión de staff): un webhook que registre una seña necesita un camino definido, política propia o función `SECURITY DEFINER` acotada, y no está resuelto. Se decide junto con WP-G13 **Desde C17:** un borrador con seña enganchada no se borra (`CONFLICT_ORDER_HAS_DEPOSIT`); desvincular la seña es de este WP.

## Resolución (resumen)

**Resolución (C20, 2026-11-30, `0044_customer_deposits_runtime.sql`; invariantes 202 a 216, `db:test` en 216/216).** RF-VTA-07 y RF-VTA-08: `sales.deposit.{list,byId,create,applyToOrder,unlink,refund}` (`apps/api/src/modules/sales/depositService.ts`, contratos en `packages/contracts/src/deposits.ts`, reglas en `packages/domain/src/sales/deposit.ts`).

- **Pasivo, no ingreso:** registrar, aplicar y devolver dejan el hecho en `unposted_events` (`deposit.received/applied/refunded`, motivo según la regla de posteo) en la misma transacción; ningún asiento (lo arma WP-H01). Dinero en guaraníes `bigint`; en moneda extranjera: WP-C20b.
- **Aplicar:** solo a un pedido `awaiting_payment` del mismo cliente, sin pasar lo que queda de la seña ni lo que falta al pedido; bloqueo pedido y luego seña (RN-RES-07), probado contra aplicar/cancelar/confirmar/devolver simultáneos. `Idempotency-Key` en registrar, aplicar y devolver.
- **Desvincular** una seña de un borrador o cancelado (C17: con seña enganchada no se borraba). **Cancelar o anular** un pedido con señas aplicadas: 409 (la API y la base); anular exige además `accounting.deposit:read`.
- **Decisión 1 (devolución):** exige `sales.order:refund` Y `accounting.deposit:write`. **Decisión 2 (system/customer):** no se abre ningún camino; queda en WP-G13. Ambas en `docs/decisiones-provisionales.md`.
- **Base (0044):** `customer_deposit_applications` pasa de solo-tenant a lectura `deposit:read` / escritura `deposit:write` sin UPDATE ni DELETE; disparadores: mismo cliente, pedido no cancelado y tope del total, `applied_pyg` = suma de aplicaciones, seña inmutable y `refunded_pyg` no baja, pedido con señas no se cancela ni se anula.
- **Pruebas:** 29 de integración como `joda_api` (concurrencia, y el `FOR UPDATE` de la base con dos conexiones), 15 invariantes, contrato y dominio al 100%; mutaciones sobre las guardas, todas detectadas.
- **Fuera de alcance → WPs nuevos:** C20b (moneda extranjera), C20c (revertir una aplicación), C20d (RLS de `unposted_events`, regla `deposit.refunded`), C20e (retención `deposit_hold`), C20f (reporte RN-SEN-04).

**PRs:** #126
