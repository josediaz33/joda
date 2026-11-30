# WP-E07 — Módulo fraccionamiento en el admin

**Estado:** ☑ hecho · **Bloque:** E · **Depende de:** C13, E04 · [Índice](../../backlog.md)

## Paquete

Módulo fraccionamiento en el admin

## Criterio de aceptación

Cola agrupada por frasco de origen; merma esperada solo como pista; la real, obligatoria y sin precarga. Usa `inventory.decant.list`, `.start` y `.execute`. **El operador puede iniciar todas las órdenes de un mismo frasco juntas** (`start` inicia una orden por llamada). Resolución (E07) abajo.

## Resolución (resumen)

**Decisiones de José sobre H1, H3 y E07 (2026-10-07): requisitos de WP-C19 y WP-E07.** Cierran los traspasos que C13 dejó abiertos. **Es diseño: este PR no implementa nada de esto** (ni el permiso, ni la función, ni la columna, ni el cambio en `plan`, ni la pantalla). El esquema lo implementa WP-B18 (serie B, antes de C19); el cambio en `plan`, C19; la pantalla, E07.

- **H1 · el vendedor planifica decants sin leer lotes y sin ver costos.** Se descarta darle `inventory.stock:read`: ese permiso incluye los costos de lote (`docs/security-spec.md` §2) y el vendedor no los ve.

**Resolución (E07, PR #119).** `/fraccionamiento` (`routes/Decants.tsx`, `components/decants/`): cola por frasco, iniciar / iniciar todas con falla parcial informada y reintento de las que faltan, y ejecutar con merma real obligatoria y sin precarga. Ve la cola `inventory.stock:read`; opera […]

**PRs:** #119, #118

_Texto completo (3 nota(s)): `git show 0eb6316:docs/backlog.md`, líneas 959–968, 1125–1127._
