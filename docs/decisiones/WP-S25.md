# Decisiones provisionales de WP-S25

Filas abiertas de WP-S25. Cómo se agrega, confirma o retira una fila: [índice](../decisiones-provisionales.md).

| WP  | Pregunta                                                       | Opción elegida                                               | Alternativa                              | Cómo revertir                                   |
| --- | -------------------------------------------------------------- | ------------------------------------------------------------ | ---------------------------------------- | ----------------------------------------------- |
| S25 | «También te puede interesar» no tenía botón de agregar         | La misma tarjeta que el catálogo, con «Agregar».             | Tarjeta de solo lectura.                 | `components/related-grid.tsx`.                  |
| S25 | En 360px «#1 más vendido» choca con el corazón                 | En celular dice «#1»; el texto completo queda para lectores. | Quitar el corazón o achicar la etiqueta. | `.badge-extra` en `globals.css`.                |
| S25 | La maqueta pone el nombre en una línea y en celular se cortaba | Una línea en escritorio, dos en ≤700px.                      | Una línea siempre.                       | `.product-info :is(h2, h3) a` en `globals.css`. |
