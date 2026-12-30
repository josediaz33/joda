# WP-S24 — Tokens, íconos y avisos; tienda sin campaña

**Estado:** ☑ hecho · **Bloque:** S · **Depende de:** S23 · **Nivel:** NORMAL · [Índice](../../backlog.md)

## Paquete

Primera parte de las mejoras de interfaz aprobadas (`joda-images/03-maqueta/MEJORAS-UI.md`): sistema de color, íconos y avisos, la tienda sin campaña y las 7 decisiones de José en la spec.

## Criterio de aceptación

- Sin crema ni beige: tokens nuevos solo en `storefront-tokens.css`, con AA.
- Íconos Lucide con trazo 1,75 y tamaños 16/20/24; avisos con ícono y texto; rojo en botones solo para borrar.
- Inicio, menú y ficha correctos sin campaña (reloj posterior al 1/1/2027) y con campaña.
- Las 7 decisiones en `frontend-spec.md` y `DESIGN.md` al día.

## Resolución

- Tokens renombrados (`page`, `surface`, `line-strong`, `pine-soft`, `sale`, `orange`, avisos) y `design-tokens.test.ts`.
- Componente `Notice` en los avisos de la bolsa y del pedido; botones `light` y `danger`, sin botón dorado.
- Sin campaña: sin enlaces ni secciones de ofertas (e2e nuevo en `vigencia.spec.ts`).
- Decisiones: [decisiones/WP-S24.md](../../decisiones/WP-S24.md).

**PR:** [#205](https://github.com/josediaz33/joda/pull/205)
