# WP-S15 — Estabilizar el e2e de la tienda

**Estado:** ☐ pendiente · **Bloque:** S · **Depende de:** S09 · **Nivel:** LIVIANO · [Índice](../backlog.md)

## Paquete

El humo «cada marca que ofrece el desplegable deja productos, y filtrar no pide nada a la red» falla de forma intermitente, igual en `main` antes de WP-S11. El logo (`components/brand.tsx`) es el único `<Link>` con precarga por defecto: pide el RSC del inicio (`__next._tree.txt`, `__next.__PAGE__.txt`) después de `networkidle`.

## Criterio de aceptación

- `prefetch={false}` en el logo, o el test deja de contar la precarga del inicio sin perder lo que verifica.
- `pnpm --filter @joda/e2e storefront -g "cada marca" --repeat-each=25` sin fallas.
