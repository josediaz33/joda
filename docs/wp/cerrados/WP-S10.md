# WP-S10 — Portadas de producto

**Estado:** ☑ hecho · **Bloque:** S · **Depende de:** S09 · **Nivel:** NORMAL · [Índice](../../backlog.md)

## Paquete

Portada propia por perfume desde `joda-images`; las que faltan, compuestas con el mismo molde y publicadas solo tras la aprobación de José.

## Criterio de aceptación

- Correspondencia portada → slug en un archivo, sin adivinar versiones.
- Una portada con decants no se usa en un producto sin decants. Sin portada aprobada: placeholder.
- El build no depende de `joda-images`; los relojes conservan su foto.

## Resolución

- `src/config/covers.ts`: confirmadas, pendientes y `APPROVED_COVERS`. `storefront:covers` genera las WebP versionadas; `storefront:compose-cover` compone las faltantes y su hoja de contacto, con números estables.
- El generador nombra los perfumes que quedan con placeholder porque ninguna portada les sirve.
- Con el snapshot del 17/12: 101 de 126 perfumes con portada y 25 pendientes de aprobación. Decisiones: [decisiones/WP-S10.md](../../decisiones/WP-S10.md). PR [#190](https://github.com/josediaz33/joda/pull/190).

Pendiente de José:

- Aprobar las pendientes y responder las versiones dudosas (ver el PR).
- `Creed Silver Mountain Water.png` tiene fondo celeste, distinto del resto.
- En el v2, «Nautica Voyage EDT» está cargado como Eau de Parfum.
- Varias fotos de sellados y testers tienen fondo gris o beige, o poca resolución: reemplazarlas en `Catalogo\SELLADOS` o `Campaña Navidad\productos`.
- `Azzaro forever wanted.png` (frasco dorado) quedó sin mapear: falta confirmar a qué versión corresponde.
