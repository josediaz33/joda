# WP-S09 — Catálogo completo

**Estado:** ☑ hecho · **Bloque:** S · **Depende de:** S06 · **Nivel:** NORMAL · [Índice](../../backlog.md)

## Paquete

Publicar todo el catálogo según la visibilidad del v2, con decants de 3, 5 y 10 ml y filtros de género y tipo.

## Criterio de aceptación

- Visibilidad por fila: `catalogVisible` en `false` oculta, `true` muestra; sin marca, los decants siempre y sellados, testers y relojes solo con stock.
- Solo decants de 3, 5 y 10 ml. Los slugs existentes no cambian.
- Género y tipo por slug en un archivo de configuración; los dudosos marcados; filtros en el catálogo.

## Resolución

- `isPublished` (`scripts/catalog/build.ts`) reemplaza a la exigencia de `catalogVisible === true`; el comando informa los decants que no salen (con motivo) y los perfumes sin clasificar.
- El decant de 30 ml sale del generador, la muestra, los textos y los tests. Una fuente de decants sin precio de 3/5/10 no ofrece decant: no se inventa.
- `src/config/perfume-categories.ts` cubre todos los perfumes del snapshot; reemplaza a las categorías del v2, que ya no se publican.
- Filtros «Género» y «Tipo» (`?genero=`, `?tipo=`). Decisiones: [decisiones/WP-S09.md](../../decisiones/WP-S09.md).
- PR: [#189](https://github.com/josediaz33/joda/pull/189).
