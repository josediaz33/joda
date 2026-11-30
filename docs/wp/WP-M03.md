# WP-M03 — Límite de tasa general

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** — · [Índice](../backlog.md)

## Paquete

Límite de tasa general (`docs/api-conventions.md` §11), transversal a todos los endpoints

## Criterio de aceptación

5/min por IP + usuario en `Autenticación`, 10/min por sesión en `Checkout`, 100/min por proveedor en `Webhooks`, 100/min por usuario en general, 300/min por IP en catálogo público — todos con `429` y `Retry-After`. **Prerrequisito de WP-G01:** sin esto, el catálogo público del storefront queda expuesto a Internet sin ningún límite de tasa
