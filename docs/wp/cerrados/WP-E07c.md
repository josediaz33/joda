# WP-E07c — Humo de fraccionamiento sobre el contrato de C19

**Estado:** ☑ hecho · **Bloque:** E · **Depende de:** C19 · [Índice](../../backlog.md)

## Paquete

Humo de fraccionamiento sobre el contrato de C19

## Criterio de aceptación

Hecho en #118 (WP-C19, porque el humo de `main` se rompía al fusionarlo): `planSmokeDecantOrder` crea por corrida un pedido propio en `awaiting_payment` (marca `Humo e2e`; el canal sale del borrador `DEV-FRACC-01` sembrado) y planifica con `saleOrderLineId`; `drainSmokeDecantOrders` reconoce los pedidos del humo por la marca. El humo pasa en CI. Lo que falta está en WP-E07e.

**PRs:** #118
