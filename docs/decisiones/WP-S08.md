# Decisiones provisionales de WP-S08

Filas abiertas de WP-S08. Cómo se agrega, confirma o retira una fila: [índice](../decisiones-provisionales.md).

| WP  | Pregunta                                                  | Opción elegida                                                                             | Alternativa                                             | Cómo revertir                                                               |
| --- | --------------------------------------------------------- | ------------------------------------------------------------------------------------------ | ------------------------------------------------------- | --------------------------------------------------------------------------- |
| S08 | ¿Los nombres de los bancos y del titular salen de la web? | Se mantienen en `/envios-y-pagos`: se pidió sacar solo la cédula, las cuentas y los alias. | Sacarlos también y enviarlos por WhatsApp con el resto. | Quitar `payments.transfer.bank` y `holder` de `business.ts` y de la página. |
