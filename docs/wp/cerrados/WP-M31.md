# WP-M31 — Dieta de contexto: el backlog pasa a índice + un…

**Estado:** ☑ hecho · **Bloque:** C · **Depende de:** — · [Índice](../../backlog.md)

## Paquete

Dieta de contexto: el backlog pasa a índice + un archivo por WP (`docs/wp/`), el playbook histórico a `docs/runbooks/archivo/`, y los niveles de proceso (CRÍTICO/NORMAL/LIVIANO) y los subagentes con modelo y esfuerzo quedan en `AGENTS.md` y `.claude/agents/`

## Criterio de aceptación

Tomar un WP típico no exige leer más de 60 KB de documentos: `docs/backlog.md` es un índice de menos de 40 KB; el detalle de cada WP está en `docs/wp/WP-<id>.md` (abiertos) o `docs/wp/cerrados/` (hechos, resolución en 15 líneas como máximo); `scripts/verificar-backlog-m31.mjs` comprueba que ningún ID ni criterio de aceptación del backlog anterior (`0eb6316`) se perdió; `docs/runbooks/prompts-playbook.md` queda solo con la plantilla vigente; `AGENTS.md` y las skills `tomar-wp` y `revisar-pr` leen índice + archivo del WP; `.claude/agents/` define modelo y esfuerzo por rol.
