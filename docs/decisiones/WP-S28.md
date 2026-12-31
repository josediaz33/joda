# Decisiones provisionales de WP-S28

Filas abiertas de WP-S28. Cómo se agrega, confirma o retira una fila: [índice](../decisiones-provisionales.md).

| WP  | Pregunta                                                                                                                               | Opción elegida                              | Alternativa                                           | Cómo revertir                                                           |
| --- | -------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- | ----------------------------------------------------- | ----------------------------------------------------------------------- |
| S28 | ¿Se conserva «Desde» delante del precio de los perfumes en los resultados del buscador? La maqueta Mj4 muestra solo el precio.         | Se conserva, como se hizo en S28.           | Quitar «Desde» y mostrar solo el precio, como en Mj4. | Quitar el `<small>Desde </small>` de `components/search-results.tsx`.   |
| S28 | ¿Se conserva el conteo «Ver los N resultados» en la salida al catálogo? La maqueta Mj4 dice «Ver todos los resultados en el catálogo». | Se conserva el conteo, como se hizo en S28. | Volver al texto fijo de Mj4.                          | Cambiar el texto del botón de salida en `components/header-search.tsx`. |
