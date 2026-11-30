# WP-A12 — Endurecer la excepción de lint de pureza para archivos…

**Estado:** ☑ hecho · **Bloque:** A · **Depende de:** A01, A06 · [Índice](../../backlog.md)

## Paquete

Endurecer la excepción de lint de pureza para archivos de test: permisos mínimos y registro de excepciones

## Criterio de aceptación

Aplicadas las vías 2 + 3: imports permitidos explícitos, `Date` solo para fixtures sin lecturas directas del reloj y registro de fecha/motivo/WP en la config; `Quantity.zero(uom)` implementado

## Resolución (resumen)

**Resuelto en WP-A12 — `Quantity.zero(uom)`.** `shared/quantity.ts` ya ofrece el constructor de cero con unidad explícita. `packages/domain/src/decant/execution.ts` usa `Quantity.zero(required.qty.uom)` para informar disponibilidad cuando falta el lote de un componente, en lugar de la autorresta […]

**Antecedente de A12.** La excepción de la regla de pureza de `packages/domain` para archivos de test (`packages/config/eslint/index.js`) apagaba la regla de imports por patrón de nombre (`*.test.ts`). Se había ensanchado con el tooling de WP-A03 al activar `checkInternals` y con la excepción de […]

- Acotar la excepción a un directorio `test/` en vez de un sufijo de nombre, para que el gate sea la ubicación del archivo y no cómo se llame.

**Resolución (A12, 2026-09-17, PR #27).** Se aplicaron las vías **2 + 3**: la regla de imports permanece activa y solo permite `vitest`/`fast-check` en tests, `vitest/config` en la configuración y `node:fs`/`node:path`/`node:url` adicionalmente en el archivo exacto `test/golden/registry.test.ts`. […]

**PRs:** #27

_Texto completo (4 nota(s)): `git show 0eb6316:docs/backlog.md`, líneas 68–76._
