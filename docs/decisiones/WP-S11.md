# Decisiones provisionales de WP-S11

Filas abiertas de WP-S11. Cómo se agrega, confirma o retira una fila: [índice](../decisiones-provisionales.md).

| WP  | Pregunta                                                                          | Opción elegida                                                                                         | Alternativa                         | Cómo revertir                                   |
| --- | --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ | ----------------------------------- | ----------------------------------------------- |
| S11 | Fecha de inicio del slide de Navidad                                              | 21/12/2026 (maqueta); fin 31/12/2026 23:59 (José). El texto no dice fechas.                            | Sin fecha de inicio.                | `CHRISTMAS_WINDOW` en `config/home.ts`.         |
| S11 | ¿Usar Embla también en las filas de productos?                                    | No: `scroll-snap` de CSS alcanza. Embla queda solo en el slider (desde S13, como mejora progresiva).   | Embla también en las filas.         | Reemplazar `use-rail.ts`.                       |
| S11 | La tarjeta de la maqueta difiere de la actual (5 ml elegido, resumida en celular) | Se usa la tarjeta del catálogo sin cambios: elige el formato disponible más barato y se ve completa.   | Preseleccionar 5 ml en el inicio.   | `initial` en `product-row.tsx`.                 |
| S11 | En pantallas de hasta 1000 px el texto completo del slide tapa los productos      | Quedan la línea superior, el título y el botón. En decants el texto va oscuro porque la foto es clara. | Mostrar todo y aceptar el solapado. | Reglas `.campaign-*` al final de `globals.css`. |
