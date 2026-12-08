# WP-M33 — Decisiones provisionales por debajo de 60 KB

**Estado:** ☑ hecho · **Bloque:** C · **Depende de:** — · [Índice](../../backlog.md)

## Paquete

`docs/decisiones-provisionales.md` pesa 159 KB, por encima del presupuesto de lectura de 60 KB

## Criterio de aceptación

Cada archivo de decisiones pesa menos de 60 KB (`wc -c`). Se logra partiéndolo o archivando las filas de bloques cerrados, a elección del desarrollo y registrado en el PR. Ninguna decisión se pierde, y el índice dice dónde está cada una. `pnpm check:decisiones` pasa sobre cada archivo que contenga filas (el chequeo acepta una ruta por parámetro). `pnpm format:check` queda en verde.

## Resolución

**Resolución (M33, 2026-12-08, docs y chequeo, sin cambio de comportamiento del sistema).**

- Partido en un archivo por WP: `docs/decisiones/WP-<id>.md` (27 archivos, el mayor 11,9 KB). `docs/decisiones-provisionales.md` quedó como índice (WP · archivo · cantidad de filas) y con las reglas de cómo se registra, confirma o retira una decisión. Se eligió conservar esa ruta porque la citan migraciones ya aplicadas (no se editan) y el seed.
- Partición con un script descartable: 127 filas antes y después, el texto de cada celda idéntico y el orden dentro de cada WP conservado.
- `pnpm check:decisiones` recorre `docs/decisiones/*.md` (cinco columnas, fila del propio WP, menos de 60 KB) y compara el índice con los archivos (archivo sin fila, fila sin archivo, cantidad distinta, tabla de decisiones en el índice). Con rutas por parámetro revisa solo esos archivos.
- Instrucciones actualizadas (`AGENTS.md`, playbook, `auditor-bloque`, `CONTRIBUTING.md`) y referencias puntuales apuntadas al archivo de su WP; migraciones, seed y `docs/runbooks/archivo/` siguen apuntando al índice.

**PRs:** [#149](https://github.com/josediaz33/joda/pull/149)
