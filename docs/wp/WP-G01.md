# WP-G01 — Base del storefront: Next.js, tipografías autoalojadas,…

**Estado:** ☐ pendiente · **Bloque:** G · **Depende de:** F03, E03 · [Índice](../backlog.md)

## Paquete

Base del storefront: Next.js, tipografías autoalojadas, lectura por vistas públicas con `joda_readonly`

## Criterio de aceptación

No accede a ninguna tabla base; `next/font/local` provee `--font-joda-display` y `--font-joda-body` con `display: swap`, dos familias como máximo y respaldo ajustado a métricas para la condensada: Android no tiene Arial Narrow y su reemplazo ancho provoca un salto de diseño. **No se publica sin WP-M03 resuelto:** el storefront es el primer endpoint público del proyecto, y sin límite de tasa general queda expuesto a Internet sin ninguna protección
