# WP-B19 — Invariante en la base: categories sin ciclos y con path…

**Estado:** ☐ pendiente · **Bloque:** B · **Depende de:** E05b · [Índice](../backlog.md)

## Paquete

Invariante en la base: `categories` sin ciclos y con `path` coherente

## Criterio de aceptación

Hallazgo de la revisión cruzada de #94. Reubicar categorías (E05b) impide el ciclo solo en el servicio, bajo el bloqueo del árbol; la base no lo garantiza. Una carga por `service_role` (ETL) o SQL a mano puede dejar un ciclo, y entonces `moveCategorySubtree` no termina (su consulta recursiva usa `UNION ALL` porque arrastra el `path`, que crece en cada vuelta; `isCategoryInSubtree` ya usa `UNION` y termina) y la pantalla de categorías lo omite sin avisar. Es un invariante, no lógica de negocio (ADR-026, que reemplazó a ADR-017): trigger que rechaza un `parent_id` que sea un descendiente del nodo (el propio nodo ya lo rechaza el `CHECK (parent_id <> id)` de 0003), con su prueba en `invariants.sql`, y una consulta de coherencia que verifique `path = path del padre / slug` en todo el árbol. Migración nueva: carril DB
