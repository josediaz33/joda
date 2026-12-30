# Decisiones provisionales de WP-S27

Filas abiertas de WP-S27. Cómo se agrega, confirma o retira una fila: [índice](../decisiones-provisionales.md).

| WP  | Pregunta                                                             | Opción elegida                                                                                              | Alternativa                   | Cómo revertir                               |
| --- | -------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- | ----------------------------- | ------------------------------------------- |
| S27 | `Mj6` no muestra el estado dentro de cada recuadro                   | El elegido lo muestra bajo el precio; en el recuadro queda «Últimas unidades» o «Consultar disponibilidad». | Sin estado en los recuadros.  | `CardAvailability` en `purchase-panel.tsx`. |
| S27 | El recuadro elegido tenía un check y `Mj6` no                        | Sin check: borde de 2px y fondo marcan la elección.                                                         | Check junto al nombre.        | `.variant-name` en `purchase-panel.tsx`.    |
| S27 | La maqueta no dibuja el aviso en celular y abajo taparía los botones | Arriba, bajo la cabecera (y bajo los filtros fijos del catálogo).                                           | Abajo, sobre la barra fija.   | `.added-toast` en `globals.css`.            |
| S27 | Cuánto dura el aviso                                                 | 4 segundos.                                                                                                 | Más tiempo o botón de cerrar. | `TOAST_MS` en `added-toast.tsx`.            |
| S27 | La ficha ya tenía «Ver mi bolsa» bajo el botón                       | Se conserva, además del aviso.                                                                              | Quitarlo.                     | `SeeBag` en `purchase-panel.tsx`.           |
