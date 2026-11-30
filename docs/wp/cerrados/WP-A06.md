# WP-A06 — packages/domain/inventory: selección de lotes por…

**Estado:** ☑ hecho · **Bloque:** A · **Depende de:** A03 · [Índice](../../backlog.md)

## Paquete

`packages/domain/inventory`: selección de lotes por política y capas de costo

## Criterio de aceptación

RN-COS-04, RN-LOT-05; el caso FIFO de dos capas da 4.350.000

## Resolución (resumen)

**Decisión de alcance de A06 (`inventory/allocation.ts`).** RN-LOT-05 no dice todo lo necesario para implementar `serial`/`manual`: dice que el lote "se elige explícitamente" (serial) o que "el operador elige el lote" (manual) — es decir, la decisión de negocio ya ocurrió _antes_ de llamar al dominio, pero no dice qué hacer cuando quedan varios candidatos igual de elegibles. Sin un criterio temporal propio para esas […]

**Hallazgo de A06, corregido de paso — `no-restricted-globals` bloqueaba fixtures de `Date` en tests.** `LotSnapshot.receivedAt`/`expiryAt` (`docs/domain-contracts.md` §6.1) son `Date`. La config de ESLint (`packages/config/eslint/index.js`) prohibía la referencia global a `Date` inclusive en […]

_Texto completo (2 nota(s)): `git show 0eb6316:docs/backlog.md`, líneas 48–50._
