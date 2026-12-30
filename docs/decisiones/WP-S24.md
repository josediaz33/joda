# Decisiones provisionales de WP-S24

Filas abiertas de WP-S24. Cómo se agrega, confirma o retira una fila: [índice](../decisiones-provisionales.md).

| WP  | Pregunta                                                                       | Opción elegida                                                                                   | Alternativa                    | Cómo revertir                                              |
| --- | ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------ | ------------------------------ | ---------------------------------------------------------- |
| S24 | La maqueta no define un borde de campo que se vea (su línea #e6e6e6 da 1,25:1) | Token `line-strong` #8b8b93 (3:1) en campos de texto y opciones del pedido.                      | Usar la línea #e6e6e6 en todo. | `--color-line-strong` en `storefront-tokens.css`.          |
| S24 | «Vaciar mi bolsa»: DsEstados lo muestra rojo y AyConfirmacion, como enlace     | Rojo con `trash-2` (es el único botón que borra); el WP de la confirmación decide el definitivo. | Enlace subrayado.              | La clase del botón en `components/order-confirmation.tsx`. |
| S24 | Qué botón reemplaza al dorado                                                  | Blanco sobre los banners oscuros; verde en el cierre por WhatsApp y en el slide claro.           | Verde en todos.                | `.button-light` en `globals.css` y quien lo usa.           |
| S24 | La maqueta de tarjetas no muestra la familia olfativa y §8.3 la pedía          | La spec la deja solo en la ficha (la tarjeta cambia en su WP).                                   | Conservarla en la tarjeta.     | `docs/frontend-spec.md` §8.3.                              |
