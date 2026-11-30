# WP-C20b — Seña en moneda extranjera

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C20 · [Índice](../backlog.md)

## Paquete

Seña en moneda extranjera

## Criterio de aceptación

Hoy `customer_deposits` solo guarda `amount_pyg` y `sales.deposit.create` solo recibe guaraníes (decisión provisional de C20). Una seña recibida en USD/BRL/ARS guarda los cuatro campos del dinero (`amount_minor`, `currency`, `fx_rate_to_pyg`, `amount_pyg`; el último es un snapshot, no un cálculo en vivo; AGENTS.md). Migración expand (columnas nuevas nullable con un CHECK de todo-o-nada y de coherencia con `amount_pyg`, redondeo solo en `money.ts`/`app.round_pyg()`), contrato, evento `deposit.received` con la moneda y pruebas. El tipo de cambio que se aplica y quién lo fija es una decisión de negocio: se registra como decisión provisional.
