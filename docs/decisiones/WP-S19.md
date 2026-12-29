# Decisiones provisionales de WP-S19

Filas abiertas de WP-S19. Cómo se agrega, confirma o retira una fila: [índice](../decisiones-provisionales.md).

| WP  | Pregunta                                                                                | Opción elegida                                               | Alternativa                                             | Cómo revertir                                                    |
| --- | --------------------------------------------------------------------------------------- | ------------------------------------------------------------ | ------------------------------------------------------- | ---------------------------------------------------------------- |
| S19 | ¿Qué muestra «Perfumes» si un perfume en frasco y decant no tiene foto del frasco solo? | El marcador «JODA», nunca la portada con decants.            | Mostrar la portada con decants hasta tener la foto.     | `withBottlePhoto` en `filters.ts`.                               |
| S19 | ¿Un sellado o tester sin decants con la caja en la foto cumple «el frasco solo»?        | Conserva su foto aprobada en S10 (puede incluir la caja).    | Reemplazarla por el frasco solo donde haya original.    | La entrada `sealed` en `config/covers.ts` y `storefront:covers`. |
| S19 | ¿La ficha y el buscador también cambian de foto?                                        | No: siguen con la portada, que muestra todos los formatos.   | Que la ficha cambie la foto al elegir sellado o tester. | Sumar el cambio de foto en `product-page.tsx`.                   |
| S19 | ¿Qué ventas ordenan «Perfumes»?                                                         | Solo líneas `sealed` y `tester`; las `partial` quedan fuera. | Contar también los frascos parciales.                   | `BOTTLE_TYPES` en `scripts/catalog/build.ts`.                    |
