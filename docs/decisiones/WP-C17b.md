# Decisiones provisionales de WP-C17b

Filas abiertas de WP-C17b. Cómo se agrega, confirma o retira una fila: [índice](../decisiones-provisionales.md).

| WP   | Pregunta                                                                          | Opción elegida                                                                                                                                | Alternativa           | Cómo revertir                                                                                           |
| ---- | --------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | --------------------- | ------------------------------------------------------------------------------------------------------- |
| C17b | ¿Con qué estado nace el canal `web`, si el storefront no vende hasta el bloque G? | **`presencial` activo y `web` INACTIVO:** `sales.order.create` rechaza un canal inactivo; nadie carga ventas a mano en un canal que no opera. | Sembrar `web` activo. | `UPDATE app.sales_channels SET is_active = true WHERE code = 'web'` (sin API de edición hasta WP-C17d). |
