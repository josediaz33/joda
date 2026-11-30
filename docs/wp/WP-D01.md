# WP-D01 — exportSnapshot.ts en el admin v2

**Estado:** ☐ pendiente · **Bloque:** D · **Depende de:** — · [Índice](../backlog.md)

## Paquete

`exportSnapshot.ts` en el admin v2: exporta el detalle completo de todas las tablas de Dexie (productos, variantes, lotes, movimientos, proveedores, órdenes, ventas, caja, señas, imágenes) más metadatos de verificación (`schemaVersion`, `exportedAt`, conteos por tabla)

## Criterio de aceptación

RF-MIG-01; el JSON permite reconstruir cualquier operación individual, no solo agregados; se puede correr sin afectar la operación
