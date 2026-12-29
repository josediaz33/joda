# Decisiones provisionales de WP-S20

Filas abiertas de WP-S20. Cómo se agrega, confirma o retira una fila: [índice](../decisiones-provisionales.md).

| WP  | Pregunta                                               | Opción elegida                                                        | Alternativa                                        | Cómo revertir                                                 |
| --- | ------------------------------------------------------ | --------------------------------------------------------------------- | -------------------------------------------------- | ------------------------------------------------------------- |
| S20 | ¿Desde qué ancho es «escritorio»?                      | Más de 1000px: columna; hasta 1000px (incluye tableta), fila y panel. | Columna desde 701px.                               | El corte en `globals.css` y `WIDE_SCREEN`.                    |
| S20 | ¿Qué pasa con las opciones que darían cero?            | No se ofrecen, como hasta ahora (también en los accesos rápidos).     | Mostrarlas deshabilitadas con 0.                   | `catalogFacets` en `filters.ts`.                              |
| S20 | ¿Qué se ve al filtrar estando abajo en la lista?       | La página vuelve al comienzo de la lista.                             | Quedarse donde está.                               | La función `filter` de `catalog-browser.tsx`.                 |
| S20 | ¿Los accesos rápidos del celular muestran la cantidad? | Sí, como en la columna.                                               | Solo el nombre.                                    | Ocultar `.facet-count` dentro de `.quick-scroll`.             |
| S20 | ¿El «atrás» del celular cierra el panel de filtros?    | No: vuelve a la página anterior, como con la bolsa.                   | Que solo cierre el panel, como el buscador en S13. | Sumar una entrada de historial al abrir (`use-modal-search`). |
