# WP-E06 — Módulo inventario en el admin

**Estado:** ☑ hecho · **Bloque:** E · **Depende de:** C10–C12, E04 · [Índice](../../backlog.md)

## Paquete

Módulo inventario en el admin

## Criterio de aceptación

Consulta de saldos, ajustes, apertura de frasco

## Resolución (resumen)

**Resolución (E06, PR #120).** `/inventario` (saldo por variante y unidades serializadas; ve `inventory.stock:read`) y `/inventario/lotes/:id` (historial con costo, ajuste con `inventory.stock:adjust`, apertura de frasco con `inventory.decant:execute`): ajuste en dos pasos con motivo obligatorio y […]

**Observación, a confirmar con el uso: la merma por decant probablemente no es proporcional al tamaño.** Lo que queda en la pipeta es parecido en un vial de 2 ml que en uno de 10, así que un factor proporcional (`waste_factor`, el trasvase de RN-FRA-05), ajustado a un tamaño, subestimaría la merma […]

**PRs:** #120

_Texto completo (2 nota(s)): `git show 0eb6316:docs/backlog.md`, líneas 1129–1133._
