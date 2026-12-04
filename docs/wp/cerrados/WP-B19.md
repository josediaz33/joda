# WP-B19 — Invariante en la base: categories sin ciclos y con path…

**Estado:** ☑ hecho · **Bloque:** B · **Depende de:** E05b · [Índice](../../backlog.md)

## Paquete

Invariante en la base: `categories` sin ciclos y con `path` coherente

## Criterio de aceptación

Hallazgo de la revisión cruzada de #94. Reubicar categorías (E05b) impide el ciclo solo en el servicio, bajo el bloqueo del árbol; la base no lo garantiza. Una carga por `service_role` (ETL) o SQL a mano puede dejar un ciclo, y entonces `moveCategorySubtree` no termina (su consulta recursiva usa `UNION ALL` porque arrastra el `path`, que crece en cada vuelta; `isCategoryInSubtree` ya usa `UNION` y termina) y la pantalla de categorías lo omite sin avisar. Es un invariante, no lógica de negocio (ADR-026, que reemplazó a ADR-017): trigger que rechaza un `parent_id` que sea un descendiente del nodo (el propio nodo ya lo rechaza el `CHECK (parent_id <> id)` de 0003), con su prueba en `invariants.sql`, y una consulta de coherencia que verifique `path = path del padre / slug` en todo el árbol. Migración nueva: carril DB

## Resolución (resumen)

**Resolución (B19, 2026-12-03, `0051_categories_tree_integrity.sql`).** La base impone el árbol de categorías; el servicio sigue decidiendo (ADR-026). Detalle en `docs/data-model.md` `4.19.

- `trg_categories_no_cycle` (BEFORE UPDATE OF `parent_id`, `tenant_id`, `SECURITY DEFINER`, falla cerrado): rechaza un padre que sea el nodo o un descendiente, con `pg_advisory_xact_lock` por tenant para que dos movimientos concurrentes que cerrarían un ciclo se serialicen (el segundo ve el árbol confirmado).
- `trg_categories_path_coherent` (constraint trigger diferido): `path` = slug (raíz) o path del padre / slug, hijos coherentes con la fila, sin ciclos (cubre el INSERT de varias filas). La migración aborta si ya hay datos incoherentes (decisión provisional).
- Invariantes 253 a 258 (`invariants.sql`, 253 en total) y prueba de dos conexiones en `apps/api/src/db/categoryTree.integration.test.ts`. 5 mutaciones detectadas (sin bloqueo, sin recorrido de ancestros, sin chequeo de path, sin ciclo diferido, sin chequeo de hijos).
- Hallazgos del camino: la FK compuesta `(parent_id, tenant_id)` ya impedía un padre ajeno; mover `path` y `parent_id` juntos ya serializa a medias por bloqueos de fila de la FK, así que la prueba mueve `parent_id` solo primero. Sin cambio de API (23514 y 23503 ya son 409; el servicio responde 400 antes).
- Fuera de alcance: orden de bloqueo entre la API y las cargas externas (WP-B23, con el contrato para quien carga en `data-model.md` §4.19).

**PRs:** #139
