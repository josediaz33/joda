# WP-C10 — Módulo inventario: consulta de saldos, ajustes,…

**Estado:** ☑ hecho · **Bloque:** C · **Depende de:** C02, A06 · [Índice](../../backlog.md)

## Paquete

Módulo inventario: consulta de saldos, ajustes, historial de lote

## Criterio de aceptación

RF-INV-03…05; un ajuste a negativo se rechaza

## Resolución (resumen)

**Resolución (C10, 2026-09-23, PR #56).** RF-INV-03…05: `inventory.stock.available` (saldo por variante desde `app.v_stock_available` — hoy `available` coincide con `onHand` porque WP-C18 todavía no puebla `stock_reservations`, pero la vista ya descuenta reservas cuando existan, sin tocar este […]

- **Bug de infraestructura encontrado y corregido en la misma rama, bloqueaba el criterio de aceptación de este WP**: `assert_movement_uom`, `init_lot_balance`, `project_lot_balance`, `assert_cost_allocation_matches`, `assert_sealed_lot_not_open` y `guard_posted_journal` […]

Verificado con Postgres/Redis reales (Testcontainers, `apps/api/src/modules/inventory/inventory.integration.test.ts`, HTTP real vía `app.inject`): saldo cero sin ningún lote; saldo reflejando la recepción inicial; ajuste positivo sin capa de costo; ajuste negativo con su capa y costo exactos; […]

**Revisión cruzada de C10 (2026-09-23).** Confirmó sin violaciones de ADR-007/ADR-008 ni de las reglas no negociables, y reprodujo activamente el bug de `search_path` (vació la migración de fix, confirmó las 4 fallas exactas, restauró el archivo) en vez de darlo por bueno. Un hallazgo real, […]

**PRs:** #56, #16

_Texto completo (4 nota(s)): `git show 0eb6316:docs/backlog.md`, líneas 860–869._
