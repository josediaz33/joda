# WP-S30 — Ofertas y confirmación

**Estado:** ☑ hecho · **Bloque:** S · **Depende de:** S29 · **Nivel:** NORMAL · [Índice](../../backlog.md)

## Paquete

Ofertas (`DsOfertas`) y confirmación del pedido (`AyConfirmacion`), `MEJORAS-UI.md` §3 y §4.

## Criterio de aceptación

- Banner más bajo, cuenta regresiva y «hasta N % menos» calculado; tarjetas con porcentaje, precio anterior en rojo de oferta y ahorro. Al terminar, quien llega a `#ofertas` ve «Las ofertas terminaron» con enlace al catálogo.
- Precio rebajado en rojo de oferta también en la ficha.
- Confirmación: check animado, tres pasos con su número (hoy los pasos no muestran número) y botones del mismo ancho.
- Cerrar la decisión provisional de S24 sobre «Vaciar mi bolsa» (botón rojo o enlace).

## Contexto del bloque

Mejoras de interfaz aprobadas (`joda-images/03-maqueta/MEJORAS-UI.md`); el sistema de color, íconos y avisos viene de [S24](WP-S24.md).

## Resolución

- Banner de 420px, «hasta N % menos», «Ver todas las ofertas» (`/catalogo?ofertas=1`) y fila «En oferta ahora».
- `offers-ended.tsx` y `use-ended-notice.ts`: aviso en `#ofertas` al vencer, también sin JavaScript (`:target`).
- Confirmación centrada con check animado, pasos numerados y botones del mismo ancho; «Vaciar mi bolsa» sigue rojo.
- Pendientes del bloque: foco tras la barra de WhatsApp, salto del logo, filas del buscador, resumen del pedido en tableta, specs al día y e2e que funciona con el export armado después de la campaña.
- Decisiones: [decisiones/WP-S30.md](../../decisiones/WP-S30.md).
- Revisión: foco al título al vaciar la bolsa, el precio de la tarjeta se funde solo al elegir formato (axe intermitente); resto en [WP-S31](../WP-S31.md).

**PR:** [#211](https://github.com/josediaz33/joda/pull/211)
