# WP-B14 — Inmutabilidad contable completa

**Estado:** ☑ hecho · **Bloque:** B · **Depende de:** B10 · [Índice](../../backlog.md)

## Paquete

Inmutabilidad contable completa (RN-CTB-06)

## Criterio de aceptación

Un asiento contabilizado no recibe INSERT, UPDATE ni DELETE de líneas. **Sin excepciones.** Hoy `guard_posted_journal` (0017) bloquea UPDATE/DELETE pero en INSERT solo verifica el tenant: cualquier staff del tenant puede agregar un par de líneas compensadas a un asiento `posted` (verificado en la segunda revisión cruzada de B10). **El flujo correcto:** el asiento nace en `draft`, se insertan las líneas, y pasa a `posted` en la misma transacción; la constraint diferida `trg_journal_balanced` valida el cuadre al COMMIT. `smoke_business_flow.sql` hoy crea el asiento directamente en `posted` y después agrega líneas: es un atajo del test, no el flujo real. **Se corrige el smoke, no se afloja la regla.** `journal_entries.status`: `posted` no vuelve a `draft` nunca. Hoy ningún trigger lo impide, y quien tiene `accounting.journal:write` puede reabrir un asiento, editarlo y volverlo a contabilizar sin rastro (verificado en la misma revisión). Un asiento contabilizado se corrige con un asiento de reversión (`reverses_id`), no se reabre. Transición gobernada por trigger, que falla cerrado, y reflejada en la máquina de estados de `packages/domain` (`shared/stateMachine.ts`, WP-A08) si corresponde. Invariantes nuevos con su prueba en `invariants.sql`, y prueba de comportamiento como `joda_api`

## Resolución (resumen)

**Resolución (B14, 2026-09-25).** `0020_journal_immutability.sql`, RN-CTB-06 sin excepciones:

- **`guard_posted_journal`** (líneas) verifica el estado del asiento también en INSERT, y bloquea todo lo que no sea `draft`. Antes, en INSERT solo miraba el tenant, y además dejaba editar las líneas de un `reversed`.

Pruebas, rojo antes y verde después:

- **Invariantes 47–62.** Sin 0020 fallan 13; los tres restantes son controles positivos o el comportamiento deliberado.

**Revisión cruzada de B14 (2026-09-25, subagente `revisor`, sesión limpia).** Probó más de 25 vías de romper RN-CTB-06 como `joda_api` real, con el owner, con el vendedor y con el vecino. Incluyó dos transacciones concurrentes que marcaban `reversed` a la vez: la segunda espera el lock, ve […]

1. ADR-017 no anotaba esta excepción. Ahora tiene una "Segunda excepción anotada", con el criterio para una tercera.

**Pregunta abierta para José, sin asumir:** ¿un asiento puede tener más de una reversión contabilizada? Hoy nada impide contabilizar dos reversiones del mismo asiento antes de marcarlo `reversed`. Una vez marcado, ya no se puede contabilizar otra: solo se revierte un `posted`.

_Texto completo (7 nota(s)): `git show 0eb6316:docs/backlog.md`, líneas 232–261._
