# WP-M09 — Prueba de paridad del mapa del asiento: base y dominio

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** B14 · [Índice](../backlog.md)

## Paquete

Prueba de paridad del mapa del asiento: base y dominio

## Criterio de aceptación

Un test contra Postgres real recorre las 9 aristas de `JOURNAL_ENTRY_TRANSITIONS` (`packages/domain/src/accounting/journalEntry.ts`) y compara cada una con lo que acepta o rechaza `trg_journal_entry_guard`, de modo que tocar un lado sin el otro deja el test en rojo. Hoy cada lado prueba su copia (`journalEntry.test.ts` y los invariantes 48, 53, 55 y 56); ADR-026 lo declara como consecuencia
