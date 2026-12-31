# WP-S29 — Filtros con selección múltiple

**Estado:** ☑ hecho · **Bloque:** S · **Depende de:** S28 · **Nivel:** NORMAL · [Índice](../../backlog.md)

## Paquete

Filtros según `DsFiltros` y `DsFiltrosMovil` (`frontend-spec.md` §8.9).

## Criterio de aceptación

- Casillas, grupos plegables, filtros aplicados arriba con «Limpiar todo», sin barra de desplazamiento dorada.
- Selección múltiple en género, tipo, tamaño, marca y familia; precio de un solo valor; «Solo ofertas», oculto sin campaña.
- Las URL actuales siguen funcionando y las facetas combinadas siguen `noindex`.
- Móvil: accesos rápidos y panel desde abajo, filas de 44 px o más y «Ver productos».

## Contexto del bloque

Mejoras de interfaz aprobadas (`joda-images/03-maqueta/MEJORAS-UI.md`); el sistema de color, íconos y avisos viene de [S24](WP-S24.md).

## Resolución

- `lib/catalog/filters.ts`: listas por grupo, parámetro repetido, `ofertas=1`, `isNoindexView`.
- `catalog-filters.tsx` y `catalog-browser.tsx`: casillas, grupos plegables, etiquetas y panel inferior.
- `use-history-entry.ts`: «atrás» cierra el panel sin perder lo elegido ni mover la página.
- Verifica `e2e/storefront/filtros.spec.ts`. No depende del código de S28. Decisiones: [decisiones/WP-S29.md](../../decisiones/WP-S29.md).

**PR:** [#210](https://github.com/josediaz33/joda/pull/210)
