# WP-T04c — Cobro repartido, en dólares y vuelto

**Estado:** ☐ pendiente · **Bloque:** T · **Depende de:** T04 · **Nivel:** CRÍTICO · [Índice](../backlog.md)

## Paquete

Lo que el v2 hacía y WP-T04 dejó fuera (decisión provisional, `docs/decisiones/WP-T04.md`): un cobro repartido en varios medios o cuentas, un cobro en dólares y el **vuelto desde otra cuenta**.

## Criterio de aceptación

- Un pedido admite varios cobros que suman su saldo (hoy el índice `payments_one_collection_per_order` permite uno solo); al pasar a `paid` la suma tiene que cerrar, y la base lo exige.
- Un cobro en dólares guarda los cuatro campos de la moneda extranjera (`amount_minor`, `currency`, `fx_rate_to_pyg`, `amount_pyg`); hoy `payments` y la comisión son solo en guaraníes.
- **Vuelto:** el cliente entrega efectivo de más y el vuelto sale de otra cuenta (entrada por lo recibido y egreso del vuelto). Lo registra solo dueño y encargado (`sales.order:refund`), nunca el vendedor; la caja cerrada rechaza el efectivo.
- Mismo criterio de seguridad que T04: el vendedor no lee el ledger y su escritura la verifica la base.
