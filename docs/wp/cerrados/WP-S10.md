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
- El generador nombra los perfumes que quedan con placeholder porque ninguna portada les sirve. `src/config/name-overrides.ts` corrige el nombre mostrado sin cambiar el slug.
- José confirmó el 23/12 las versiones dudosas (Sauvage EDT, Black Opium Over Red, Born in Roma Intense, Irresistible EDP y The Most Wanted EDP Intense).
- Con el snapshot del 17/12: 125 de 126 perfumes con portada. Los testers se rehicieron con su caja; falta aprobar el de Blue Seduction ([seguimiento](https://github.com/josediaz33/joda/pulls?q=head%3Afeat%2Fs10b-testers)). Decisiones: [decisiones/WP-S10.md](../../decisiones/WP-S10.md). PR [#190](https://github.com/josediaz33/joda/pull/190).

Pendiente de José:

- Aprobar el ítem 31 de la hoja de contacto (tester Blue Seduction).
- `Creed Silver Mountain Water.png` tiene fondo celeste, distinto del resto.
- En el v2, «Nautica Voyage EDT» y «TESTER Sauvage EDT» están cargados como Eau de Parfum, y «Black Opium Red Velvet» tiene el nombre corregido solo en la tienda.
- Varias fotos de sellados y testers tienen fondo gris o beige, o poca resolución: reemplazarlas en `Catalogo\SELLADOS` o `Campaña Navidad\productos`.
- `Azzaro forever wanted.png` (frasco dorado) quedó sin mapear: falta confirmar a qué versión corresponde.
