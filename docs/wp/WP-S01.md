# WP-S01 — Script del catálogo desde el snapshot

**Estado:** ☐ pendiente · **Bloque:** S · **Depende de:** S00 · **Nivel:** NORMAL · [Índice](../backlog.md)

## Paquete

Script `pnpm storefront:catalog` que lee el snapshot del v2 y genera el catálogo público del storefront.

## Criterio de aceptación

- Lee el snapshot (argumento o `LEGACY_SNAPSHOT_PATH`; cae a la ruta local de José) y emite solo productos con `catalogVisible`.
- Emite únicamente lo público: nombre, marca, descripción, categorías, formatos con precio, precio por ml, disponibilidad booleana e imágenes.
- Precio por ml en **enteros** (guaraníes, sin flotantes), calculado en el script, no en la UI.
- Disponibilidad booleana: sellado si `stockSealed > 0`; decant si los ml abiertos más los sellados alcanzan el formato; si no, «Consultar disponibilidad».
- Imágenes con `sharp`: variantes responsivas en webp. Slugs estables entre corridas.
- La salida (catálogo e imágenes) queda fuera de git (`.gitignore`).
- Interfaz `CatalogSource` con `SnapshotSource` (ya existe el stub vacío en `apps/storefront/src/lib/catalog/source.ts`).
- Prueba de que ningún campo prohibido sale en la salida.

## Contexto del bloque

Todo el bloque S respeta [ADR-027](../adr/027-storefront-temporada.md): sitio 100 % estático, sin servidor, sin base de datos, sin pagos online y sin guardar datos de clientes. No toca migraciones, `apps/api`, `packages/db` ni `packages/domain`. El snapshot del v2 (clientes, costos, proveedores) **nunca** se commitea ni llega al sitio: cualquier costo, proveedor, cliente, stock exacto o campo interno en el build exportado es bloqueante.

## Notas heredadas de S00

- La disponibilidad pública se expone como **estado** (Disponible / Últimas unidades / Agotado), no como cantidad; el script solo emite lo que la UI necesita para ese estado, nunca el stock exacto.
- **Deuda para G01:** `/fonts/...` absoluto y componentes de catálogo cliente (ver WP-S02).
