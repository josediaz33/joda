# WP-A09 — packages/domain/sales: totales, descuentos, TTL de…

**Estado:** ☑ hecho · **Bloque:** A · **Depende de:** A03, A04 · [Índice](../../backlog.md)

## Paquete

`packages/domain/sales`: totales, descuentos, TTL de reserva, señas

## Criterio de aceptación

RN-VTA-01, RN-RES-02, RN-SEN-01…04

## Resolución (resumen)

**Decisiones de alcance de A09, deliberadas — no son omisiones porque no hay regla que las respalde.** "Precio por canal" (`sales/pricing.ts` en el mapa de módulos de `docs/domain-contracts.md` §2) queda sin implementar y **sin WP asignado todavía**: ninguna regla `RN-XXX` de `docs/domain-rules.md` lo cubre, y `channel_listings.price_override_pyg` (`packages/db/migrations/0006_sales.sql`) es hoy un override nullable […]

**Hallazgo de A09, corregido de paso — título ambiguo en el caso borde #19 del catálogo.** La fila decía "descuento mayor al subtotal", pero el comportamiento esperado es el invariante `total_pyg ≥ 0` — no son la misma condición cuando `shipping_pyg` compensa un descuento grande […]

**Patrón nuevo de A09, catalogado — vencimiento futuro como epoch-ms.** `sales/reservation.ts` necesitaba devolver "cuándo vence" una reserva calculada a partir de una duración, y `packages/domain` no puede construir un `Date` nuevo (`no-restricted-globals`). Se resolvió devolviendo el vencimiento […]

**PRs:** #19

_Texto completo (3 nota(s)): `git show 0eb6316:docs/backlog.md`, líneas 78–82._
