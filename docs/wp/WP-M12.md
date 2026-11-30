# WP-M12 — Chequeo mecánico de migraciones consecutivas e…

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** B03 · [Índice](../backlog.md)

## Paquete

Chequeo mecánico de migraciones consecutivas e invariantes sin números repetidos

## Criterio de aceptación

Hallazgo de la revisión del PR #92 (2026-10-08), de severidad baja. La regla de proceso de `CONTRIBUTING.md` §6 («el número de migración y de invariante se fija al fusionar») es solo prosa: el runner ordena las migraciones por nombre de archivo, no hay tabla de versiones, y `results.n` de `invariants.sql` no tiene unicidad, así que `runInvariants` cuenta el total y no detecta un número repetido. Un chequeo en `packages/db/scripts`, que corra en `db:test` y en CI, que falle si las migraciones no son consecutivas (`0001` a `N`, sin huecos ni duplicados) o si los invariantes de `invariants.sql` no son `1` a `N` sin repetidos, y que compare `N` con `EXPECTED_INVARIANT_COUNT`. Criterio: una prueba que duplique un número y falle, y otra que deje un hueco y falle
