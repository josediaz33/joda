# WP-S10 — Portadas de producto

**Estado:** ☑ hecho · **Bloque:** S · **Depende de:** S09 · **Nivel:** NORMAL · [Índice](../../backlog.md)

## Paquete

Portada propia por perfume desde `joda-images`; las que faltan, compuestas con el mismo molde y publicadas solo tras la aprobación de José.

## Criterio de aceptación

- Correspondencia portada → slug en un archivo, sin adivinar versiones.
- Una portada con decants no se usa en un producto sin decants. Sin portada aprobada: placeholder.
- El build no depende de `joda-images`; los relojes conservan su foto.

## Resolución

- `src/config/covers.ts`: confirmadas, pendientes y `APPROVED_COVERS`. `storefront:covers` genera las WebP versionadas de `apps/storefront/covers/`; `storefront:compose-cover` compone las faltantes y su hoja de contacto.
- Con el snapshot del 17/12: 101 de 126 perfumes con portada y 25 pendientes de aprobación. Decisiones: [decisiones/WP-S10.md](../../decisiones/WP-S10.md).
