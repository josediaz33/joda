# WP-E07c — Humo de fraccionamiento sobre el contrato de C19

**Estado:** ☑ hecho · **Bloque:** E · **Depende de:** C19 · [Índice](../../backlog.md)

## Paquete

Humo de fraccionamiento sobre el contrato de C19

## Criterio de aceptación

Hecho en #118 (WP-C19, porque el humo de `main` se rompía al fusionarlo): `planSmokeDecantOrder` crea por corrida un pedido propio en `awaiting_payment` (marca `Humo e2e`; el canal sale del borrador `DEV-FRACC-01` sembrado) y planifica con `saleOrderLineId`; `drainSmokeDecantOrders` reconoce los pedidos del humo por la marca. El humo pasa en CI. Lo que falta está en WP-E07e.

## Resolución

**Resolución (E07c, 2026-11-30; hecho en el PR de C19, no en uno propio).**

- Al fusionar C19 el humo de `main` se rompía (la confirmación exige una línea de venta para planificar un decant), así que el humo se adaptó en el mismo PR (#118).
- `e2e/helpers/decants.ts`: `planSmokeDecantOrder` crea por corrida un pedido propio en `awaiting_payment` (marca `Humo e2e`; el canal sale del borrador `DEV-FRACC-01` sembrado) y planifica con `saleOrderLineId`.
- `drainSmokeDecantOrders` reconoce los pedidos del humo por la marca y sigue ejecutando, no cancelando (la cancelación llegó con C13c).
- El humo pasa en CI (5 checks en verde en `566324f`). No se corrió `--repeat-each=30`.
- Pendiente, y por eso E07c es ☑ solo por lo hecho: el drenaje que cancela y la repetición ×30, en WP-E07e (depende de C13c).

**PRs:** [#118](https://github.com/josediaz33/joda/pull/118)
