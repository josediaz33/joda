# WP-E14 — Layout y navegación del admin; humo móvil

**Estado:** ☑ hecho · **Bloque:** E · **Depende de:** E04 · [Índice](../../backlog.md)

## Paquete

Menú lateral agrupado y filtrado por permisos (contraíble en escritorio, panel en el celular) y humo de Playwright también a 360 px.

## Criterio de aceptación

Grupos Ventas, Inventario, Compras, Catálogo y Administración, más Inicio; solo lo que el rol puede ver; configuración en un solo archivo; ruta activa marcada; panel móvil con foco atrapado, Escape y cierre al navegar; CI corre el humo con viewport de celular.

## Resolución

- `apps/admin/src/navigation.ts` es la única fuente del menú; `components/layout/AppLayout.tsx` lo dibuja (menú fijo desde 1024 px, `Sheet` de Radix por debajo).
- Las rutas y sus `Guard` quedan en `App.tsx` (carga diferida sin cambios): `navigation.test.tsx` falla si el menú y la guarda piden permisos distintos.
- Permisos sin cambios. Sin entrada «Venta rápida»: la agrega WP-E16.
- `pnpm e2e:smoke:movil` y job «E2E smoke celular (360 px)» con entorno propio; `e2e/helpers/navigation.ts` sirve a los dos tamaños. Ningún spec excluido.
- PR: [#161](https://github.com/josediaz33/joda/pull/161).
