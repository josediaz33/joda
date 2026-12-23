# WP-T06 — Tesorería en el admin

**Estado:** ☑ hecho · **Bloque:** T · **Depende de:** T01 a T05 · **Nivel:** NORMAL · [Índice](../../backlog.md)

## Paquete

Las pantallas de tesorería.

## Criterio de aceptación

- Cuentas con su saldo y capital total; alta con saldo inicial, edición y archivo; ajuste (solo dueño, con motivo).
- Extracto y diario filtrables por fechas, cuenta, tipo y categoría, con ingresos, egresos y saldo.
- Transferir y anular; registrar gasto, retiro, devolución u otro ingreso; categorías (solo dueño); categoría en Caja.
- Responsivo, oculto para quien no tiene permiso (el vendedor no ve nada), formatos de `packages/ui`, contratos y humo.
- Cobros, señas, comisiones y pago a proveedor pasaron a [WP-T06b](../WP-T06b.md).

## Resolución (resumen)

**Resolución (T06, 2026-12-23, sin migraciones ni permisos nuevos).**

- **Admin:** `/cuentas`, `/cuentas/movimientos` (extracto y diario) y `/cuentas/categorias`; grupo «Tesorería» en el menú; selector y columna de categoría en Caja.
- **Único cambio de contrato:** `accountMovementSchema` suma `paymentId` (la base no deja anular a mano el movimiento de un cobro y la pantalla no lo sabía).
- El extracto pide todas las páginas de cada cuenta (la API lista por cuenta): con más de 5.000 en el período por cuenta, pide acortar las fechas.
- Las consultas `accounting.*` salen sin lote (límite de ruta de [WP-E15c](../WP-E15c.md)). Fechas de Asunción en `packages/ui/format/date`.
- **Preguntas abiertas:** decisiones provisionales en `docs/decisiones/WP-T06.md`.
- **Fuera de alcance:** [WP-T06b](../WP-T06b.md), saldos en el inicio ([WP-E15b](../WP-E15b.md)), conciliación ([WP-T07](../WP-T07.md)).

**PRs:** #183
