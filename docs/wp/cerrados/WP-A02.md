# WP-A02 — Esqueleto de los tres apps con "hola mundo" y el…

**Estado:** ☑ hecho · **Bloque:** A · **Depende de:** A01 · [Índice](../../backlog.md)

## Paquete

Esqueleto de los tres apps con "hola mundo" y el pipeline de CI

## Criterio de aceptación

`pnpm build` produce los tres artefactos; el CI corre en un PR con sus tres checks (`Typecheck + lint + format`, `Test`, `Build`). GitHub Pro evaluado y descartado por ahora, no queda pendiente abierto: el CI en cada PR cubre lo que importa hoy, y `required_status_checks` del lado del servidor se reevalúa recién cuando entre alguien más al repositorio (ver CONTRIBUTING.md §10)

## Resolución (resumen)

**Riesgo conocido para A02 (pipeline de CI).** Turborepo necesita resolver el binario del gestor de paquetes (`pnpm`) como ejecutable real en el `PATH` del sistema — no alcanza con que `corepack pnpm <comando>` funcione. `corepack enable` instala esos shims en `C:\Program Files\nodejs\`, que en […]

_Texto completo (1 nota(s)): `git show 0eb6316:docs/backlog.md`, líneas 84–84._
