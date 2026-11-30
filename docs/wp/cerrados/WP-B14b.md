# WP-B14b — Un asiento se revierte una sola vez

**Estado:** ☑ hecho · **Bloque:** B · **Depende de:** B14 · [Índice](../../backlog.md)

## Paquete

Un asiento se revierte una sola vez

## Criterio de aceptación

Pregunta abierta de B14 y H2 de la revisión de B12, decidida por José (2026-09-25): índice único parcial sobre `journal_entries.reverses_id` para los asientos no borrador. Invariante con su prueba y test como `joda_api`

## Resolución (resumen)

**Resolución (B14b, 2026-09-25).** `0025_single_reversal.sql`: índice único parcial `journal_entries_single_reversal` sobre `reverses_id`, `WHERE reverses_id IS NOT NULL AND status <> 'draft'`. Responde la pregunta abierta de B14 y el H2 de la revisión de B12: un asiento se revierte una sola vez.

- Declarativo, no un trigger: falla cerrado y no depende de visibilidad ni permisos. Dos transacciones que contabilizan a la vez esperan una a la otra, y la segunda falla con 23505.

Pruebas, rojo antes y verde después:

- **Invariante 75:** segunda reversión contabilizada, rechazada. Sin 0025 se acepta.

_Texto completo (4 nota(s)): `git show 0eb6316:docs/backlog.md`, líneas 391–401._

## Ver también

- La nota de [WP-B09b](WP-B09b.md) también menciona a este WP.
