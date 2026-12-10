# Paquetes de trabajo (WP)

[Índice](../backlog.md) · Texto movido desde el índice por WP-M32, para que `docs/backlog.md` quede por debajo de 40 KB. El texto anterior a la reestructuración del índice (WP-M31) está en `git show 0eb6316:docs/backlog.md`.

Identificador: `WP-<bloque><nn>`. Referencialo en la rama, el commit y el PR. Cada WP tiene una fila en el índice y un archivo: `wp/WP-<id>.md` mientras está abierto, `wp/cerrados/WP-<id>.md` cuando está hecho. Estados: ☐ pendiente · ◐ en curso · ☑ hecho.

## Convenciones del índice

- **Al crear un WP:** una fila nueva y su archivo. Celdas cortas: el texto largo va al archivo del WP, y ninguna celda puede ser más ancha que su columna (Prettier re-alinea la tabla entera y choca con otros PR). Verificá el ID libre en `origin/main` y en las ramas remotas.
- **Al cerrar un WP:** cambiar su estado en la fila, mover `wp/WP-<id>.md` a `wp/cerrados/` y recortar su resolución a 15 líneas como máximo, con los enlaces a sus PR.
- **Presupuesto:** `docs/backlog.md` pesa menos de 40 KB (`wc -c`). La prosa vive acá, no en el índice.

## Cómo tomar un paquete

1. Buscá su fila (`grep "WP-<id>" docs/backlog.md`) y verificá que sus dependencias estén en ☑.
2. Leé su archivo `docs/wp/WP-<id>.md` (criterio de aceptación, decisiones y notas) y, de los demás documentos, **solo las secciones que ese archivo cite** (ubicalas con `grep -n`). Sumá el archivo de `.claude/rules/` del área si no se cargó solo.
3. Rama `feat/<área>-<tema>` referenciando el `WP`.
4. Trabajá **solo ese paquete**. Si el alcance crece, pará y consultá.
5. Verificá con la lista de `AGENTS.md` §"Cómo verificar tu trabajo".
6. PR con la plantilla de `CONTRIBUTING.md`. Al cerrar el WP: estado en la fila, archivo a `wp/cerrados/` con la resolución recortada.

## Metas de los bloques

- **A — Fundación:** monorepo funcionando, con la lógica de negocio del v2 extraída y testeada. **Es el bloque que produce el activo más valioso del proyecto.**
- **B — Esquema:** la base de datos ejecutable, con sus invariantes probados. **Ya existe validada; este bloque la incorpora al repositorio.**
- **C — API:** backend funcional con autenticación, permisos y los módulos operativos.
- **T — Tesorería:** cuentas, saldos, transferencias, cobros y egresos; saldos solo para `owner` y `manager`, garantizado en la base.
- **Paridad con el v2:** lo que le falta al sistema nuevo para reemplazar al v2 ([matriz](../paridad-v2.md)); sus WPs son compuerta de F02.
- **D — Migración:** los datos del v2 en la nube, verificados.
- **E — Backoffice:** el admin operando contra la API. Migración módulo a módulo.
- **F — Corte:** operar en la nube. **Es la meta intermedia del proyecto: un sistema en producción vale más que tres a medias.**
- **G-bis — Contenido (no es trabajo de código):** el posicionamiento no se gana con HTML impecable si las fichas repiten la descripción del fabricante. Esto lo hacés vos, no un agente.
- **I — Posterior:** según demanda real, sin orden fijo ([notas-bloque-I](notas-bloque-I.md)).

**El camino crítico hasta operar en la nube es:** A → B → C → D → E → **F**, con T y la paridad con el v2 antes del corte. El storefront viene después, y es mucho más simple sobre un ERP que ya opera.
