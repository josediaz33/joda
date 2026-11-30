# WP-M07 — Excluir dist/ de Vitest en @joda/contracts

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** M01 · [Índice](../backlog.md)

## Paquete

Excluir `dist/` de Vitest en `@joda/contracts`

## Criterio de aceptación

`packages/contracts/vitest.config.ts` excluye `dist/**`; hoy `vitest list` descubre 8 tests de `src/` y 8 de `dist/`, y cada uno corre dos veces. Mismo arreglo que M01 y M06; hallado en la revisión cruzada de WP-M06.
