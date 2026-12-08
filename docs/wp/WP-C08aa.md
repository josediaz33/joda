# WP-C08aa — Pulido de WP-C08y: hallazgos no bloqueantes de la…

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C08y · [Índice](../backlog.md)

## Paquete

Pulido de WP-C08y: hallazgos no bloqueantes de la revisión de #111

## Criterio de aceptación

(1) Archivar no deja entrada en la bitácora, a diferencia de `publish`, `unpublish` y `activate`; ahora que archivar un publicado tiene permiso propio (RN-CAT-07), auditarlo con el antes y el después. (2) La rama 403 de `archiveProduct` asume que quien archiva no puede publicar; para un publicador solo es alcanzable en una carrera de tres actores (se reactiva entre la escritura y la relectura), con un mensaje equivocado: de la misma familia que el ítem (2) de WP-C08x. (3) Dos huecos en las pruebas: el 404 idéntico solo se prueba con el owner (la rama sin `publish` pasa por las mismas líneas, pero no con `mutateAs`), y la prueba de «ya archivado» pasa igual con o sin `status: { not: "archived" }` en la escritura. (4) `archiveProductInput` (`packages/contracts/src/catalog.ts`) no documenta el permiso condicional como sí hace `activateProductInput`, y `docs/api-conventions.md` §9.3 solo cita `activate`: se suma al ítem (1) de WP-C08y. (5) `UpdateProductPatch.status` (`repository.ts`) sigue siendo escribible por `updateProductRow`; hoy nadie lo pasa y `updateProductInput` es estricto, pero quien lo hiciera saltearía el control de permisos de archivar y de activar: sacar `status` del patch. (6) **Consecuencia que conviene confirmar con José:** un producto publicado que archiva quien tiene `publish` conserva `published_at`; si después lo reactiva quien solo tiene `write`, queda sin publicación (RN-CAT-04). No saca nada de la tienda, porque ya estaba archivado, pero borra la publicación sin `publish`.

## Avance

**2026-12-08, [#PRNUM](https://github.com/josediaz33/joda/pull/PRNUM).** Hecho junto con el ítem (1) de WP-C08y: (4) `archiveProductInput` documenta el permiso condicional y `docs/api-conventions.md` §9.3 cita `catalog.product.archive`. Sigue abierto lo demás: (1) auditoría, (2) y (3) carreras y pruebas de permisos, (5) control de permisos del patch (nivel CRÍTICO) y (6) para confirmar con José.
