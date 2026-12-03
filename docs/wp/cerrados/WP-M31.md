# WP-M31 — Dieta de contexto: el backlog pasa a índice + un…

**Estado:** ☑ hecho · **Bloque:** C · **Depende de:** — · [Índice](../../backlog.md)

## Paquete

Dieta de contexto: el backlog pasa a índice + un archivo por WP (`docs/wp/`), el playbook histórico a `docs/runbooks/archivo/`, y los niveles de proceso (CRÍTICO/NORMAL/LIVIANO) y los subagentes con modelo y esfuerzo quedan en `AGENTS.md` y `.claude/agents/`

## Criterio de aceptación

Tomar un WP típico no exige leer más de 60 KB de documentos: `docs/backlog.md` es un índice de menos de 40 KB; el detalle de cada WP está en `docs/wp/WP-<id>.md` (abiertos) o `docs/wp/cerrados/` (hechos, resolución en 15 líneas como máximo); una verificación única (`scripts/verificar-backlog-m31.mjs`, retirado después) comprobó que ningún ID ni criterio de aceptación del backlog anterior (`0eb6316`) se perdió; `docs/runbooks/prompts-playbook.md` queda solo con la plantilla vigente; `AGENTS.md` y las skills `tomar-wp` y `revisar-pr` leen índice + archivo del WP; `.claude/agents/` define modelo y esfuerzo por rol.

## Resolución

**Resolución (M31, 2026-11-30, docs sin cambio de comportamiento).**

- `docs/backlog.md` pasó a índice de una línea por WP; el detalle de cada uno quedó en `docs/wp/WP-<id>.md` (abiertos) y `docs/wp/cerrados/` (hechos, resolución en 15 líneas como máximo).
- El backlog monolítico anterior sigue en `git show 0eb6316:docs/backlog.md`, y el playbook histórico en `docs/runbooks/archivo/`; `docs/runbooks/prompts-playbook.md` quedó solo con la plantilla vigente.
- `AGENTS.md` y las skills `tomar-wp` y `revisar-pr` leen índice más archivo del WP; los niveles de proceso (CRÍTICO, NORMAL, LIVIANO) están en `AGENTS.md` y los agentes con su modelo y esfuerzo en `.claude/agents/`.
- Verificación: `scripts/verificar-backlog-m31.mjs` comprobó una sola vez que ningún ID, criterio ni nota de `0eb6316` se perdió. Era una prueba de la migración, no un chequeo vivo: comparaba contra un backlog congelado y falló en cuanto el índice sumó WPs. Se retiró en WP-B3 (recuperable con `git log --diff-filter=D -- scripts/verificar-backlog-m31.mjs`).

**PRs:** [#123](https://github.com/josediaz33/joda/pull/123)
