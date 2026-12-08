# WP-C08y — Pulido de WP-C08q: hallazgos no bloqueantes de la…

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C08q · [Índice](../backlog.md)

## Paquete

Pulido de WP-C08q: hallazgos no bloqueantes de la revisión de #107

## Criterio de aceptación

(1) Comentarios desactualizados: el de `activateProductInput` (`packages/contracts/src/catalog.ts`) y `docs/api-conventions.md` §9.3 hablan solo de pasar un borrador a activo y de que `publish` hace falta si tiene `published_at`; no mencionan la reactivación de un archivado, que pide solo `write`. (2) La rama `PRODUCT_RE_ARCHIVED_ERROR` de `activateProduct` (409 «volvé a intentarlo», alcanzable solo si otro pedido reactiva y un tercero vuelve a archivar entre las dos escrituras) no tiene prueba. (3) `else if (await reactivate(...)) { /* comentario */ }` tiene el cuerpo vacío: legible, pero se puede escribir mejor. (4) El SQL crudo de `reactivateArchivedProductRow` aísla solo por RLS (no filtra por `tenant_id` como el SQL crudo de ventas y mercado) y ninguna prueba ejercita un archivado de otro tenant: agregar el filtro y la prueba de 404 idéntico. (5) Admin: el aviso «se reactivó» sale también si la API respondió 200 sin cambiar nada (ya estaba activo por una carrera), y antes de reactivar el botón no avisa que un archivado publicado va a perder su publicación; decirlo. (6) **Resuelto el 2026-10-23, decisión de José (RN-CAT-07):** archivar un producto publicado exige `publish`, con `write` alcanza si no está publicado (el mismo criterio que activar); quien solo tiene `write` ya no puede despublicar archivando y reactivando. `archiveProduct` recibe `canPublish` del router y escribe de forma condicional (probado con una carrera reteniendo la fila). Los ítems (1) a (5) siguen abiertos

## Avance

**2026-12-08, [#PRNUM](https://github.com/josediaz33/joda/pull/PRNUM) (pulido liviano del catálogo).** Hechos: (1) el comentario de `activateProductInput` y `docs/api-conventions.md` §9.3 mencionan la reactivación de un archivado con solo `write` (y, de paso, el permiso condicional de archivar: ítem 4 de WP-C08aa); (3) la rama de `reactivate` en `activateProduct` ya no tiene el cuerpo vacío. **Siguen abiertos**, de nivel CRÍTICO: (2) la prueba de la carrera de tres actores (concurrencia), (4) el filtro por `tenant_id` del SQL crudo y su prueba de 404 (aislamiento entre tenants); y (5), del admin, que cambia lo que se le muestra al usuario.
