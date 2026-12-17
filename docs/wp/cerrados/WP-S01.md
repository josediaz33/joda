# WP-S01 — Script del catálogo desde el snapshot

**Estado:** ☑ hecho · **Bloque:** S · **Depende de:** S00 · **Nivel:** NORMAL · [Índice](../../backlog.md)

## Paquete

Script `pnpm storefront:catalog` que lee el snapshot del v2 y genera el catálogo público del storefront.

## Resolución

- `apps/storefront/scripts/catalog/` (`build.ts` puro, `images.ts`, `snapshot.ts`) y `scripts/build-catalog.ts`. Origen: `--snapshot`, luego `LEGACY_SNAPSHOT_PATH`, luego `~/Desktop/joda-datos/snapshot-20261217.json`. Imprime solo conteos.
- Salida fuera de git: `apps/storefront/.generated/catalog.json` y `public/catalog-img/*.webp` (sharp, 240/480/800 px, sin agrandar, sin metadatos EXIF).
- Lista blanca: cada objeto se arma campo por campo, nunca se copia una fila. Solo `catalogVisible`; precios como string entero y precio por ml entero (BigInt, sin flotantes); `id` = slug (el id del v2 no sale).
- Disponibilidad como estado (`available`/`low`/`consult`), nunca cantidades; matiz sobre ADR-027 («booleana»): decisiones en [decisiones/WP-S01.md](../../decisiones/WP-S01.md).
- Slugs: marca + nombre, desduplicados por id del v2 ascendente sobre todos los productos; un producto nuevo no quita el slug a otro y ocultar uno no corre los demás.
- `CatalogSource` suma `listCategories()`; `SnapshotSource` lee lo generado (vacío si falta, salvo `CATALOG_REQUIRED=1`, que corta el build). Portada conectada al catálogo real; `types.ts` y componentes ajustados (imagen `<img srcSet>`, `availability`, marca; sin movimiento/diámetro: el v2 no los tiene).
- `privacy.test.ts` falla si sale cualquier clave o valor prohibido (costos, stock, notas, ids, proveedores, clientes); `storefront` pasa a tener `vitest`.
- Verificado con el snapshot real: salida idéntica entre corridas y ningún nombre/teléfono de cliente, proveedor ni nota en el catálogo ni en `out/`.
- PR: [#174](https://github.com/josediaz33/joda/pull/174) (rama `feat/s01-catalogo-snapshot`).
