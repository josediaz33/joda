# WP-C08c — Traducir el unique violado de Prisma

**Estado:** ☑ hecho · **Bloque:** C · **Depende de:** C08 · [Índice](../../backlog.md)

## Paquete

Traducir el unique violado de Prisma (`P2002`) a 409 en vez de 500

## Criterio de aceptación

Hoy `errorMapper.ts` solo conoce SQLSTATE de cinco caracteres (`23505`); Prisma lanza `P2002` para un unique violado y cae en `INTERNAL` 500. Un SKU duplicado en `catalog.variant.create` lo reproduce. Encontrado en WP-C11 al agregar el índice de granel único por producto; C11 no lo arregla y evitó su propio caso con una verificación previa. El criterio: un SKU duplicado da 409 `CONFLICT_DUPLICATE`, con test. También dos altas simultáneas de la variante de granel del mismo producto: la verificación previa de `createVariant` no cierra esa carrera, el índice de `0028` sí, y llega como `P2002`
