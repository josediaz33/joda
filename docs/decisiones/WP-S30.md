# Decisiones provisionales de WP-S30

Filas abiertas de WP-S30. Cómo se agrega, confirma o retira una fila: [índice](../decisiones-provisionales.md).

| WP  | Pregunta                                                                            | Opción elegida                                                                                | Alternativa                                   | Cómo revertir                                   |
| --- | ----------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- | --------------------------------------------- | ----------------------------------------------- |
| S30 | El WP pide el precio anterior en rojo de oferta y `DsOfertas` lo muestra gris       | Gris tachado, como la maqueta; el rojo es solo del precio rebajado.                           | Anterior también en rojo.                     | Color de `.offer-before` en `globals.css`.      |
| S30 | Quién ve «Las ofertas terminaron»                                                   | Quien llega a `#ofertas` o las estaba mirando al vencer; al entrar al inicio no se muestra.   | Mostrarlo siempre en el inicio tras la fecha. | `use-ended-notice.ts` y `.offers-ended`.        |
| S30 | La maqueta acorta los pasos y quita el costo de envío y la falta de reserva         | Se conservan las dos frases en los pasos 2 y 3.                                               | Los textos cortos de la maqueta.              | `NEXT_STEPS` en `order-confirmation.tsx`.       |
| S30 | «Vaciar mi bolsa»: botón rojo (`DsEstados`) o enlace (`AyConfirmacion`), era de S24 | Botón rojo, del mismo ancho que los otros dos, debajo de ellos.                               | Enlace subrayado.                             | La clase del botón en `order-confirmation.tsx`. |
| S30 | Buscador angosto: con nombre de dos líneas el precio quedaba 8px más abajo          | El texto, seguido, se apoya en el pie de la foto: línea secundaria y precio parejos en todas. | Centrado con la foto (como en S28).           | `grid-template-rows` de `.search-row`.          |
