# Decisiones provisionales de WP-S23

Filas abiertas de WP-S23. Cómo se agrega, confirma o retira una fila: [índice](../decisiones-provisionales.md).

| WP  | Pregunta                                                                                                         | Opción elegida                                                                | Alternativa                                  | Cómo revertir                                                          |
| --- | ---------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- | -------------------------------------------- | ---------------------------------------------------------------------- |
| S23 | «Frasco solo sobre blanco» en los sets (Kit Light Blue, Set Acqua di Giò)                                        | Se muestra el set completo: es lo que se vende.                               | Solo el frasco principal.                    | Recomponer con `compose-cover` otra foto y correr `storefront:covers`. |
| S23 | La foto de L'Affair Alora no dice la concentración y algunas tiendas listan también un «extrait» con ese nombre  | Se publica: marca y nombre coinciden con el lanzamiento (Fragrantica 142829). | Dejarla sin foto hasta que José la confirme. | Quitar el slug de `APPROVED_COVERS` y correr `storefront:covers`.      |
| S23 | ¿Se quita la caja a las fotos de sellados y testers que ya estaban publicadas, y a las de la sección de ofertas? | No: solo las nuevas salen con el frasco solo; lo publicado no se toca.        | Rehacer también esas.                        | No hay nada que revertir: es un trabajo aparte.                        |
