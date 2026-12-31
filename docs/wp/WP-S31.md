# WP-S31 — Cabos sueltos de campaña y confirmación

**Estado:** ☐ pendiente · **Bloque:** S · **Depende de:** S30 · **Nivel:** LIVIANO · [Índice](../backlog.md)

## Paquete

Tres detalles de la confirmación del pedido y del fin de campaña que quedaron de la revisión de [S30](cerrados/WP-S30.md).

## Criterio de aceptación

- Al recargar o entrar directo a la confirmación, sin el enlace del último pedido, el texto no dice «enviá el mensaje que se abrió» ni promete un botón de WhatsApp que no está.
- «Las ofertas terminaron» aparece, con la página abierta al vencer, solo a quien estaba mirando las ofertas (hoy le sale a cualquiera con el inicio abierto), como dice la [decisión](../decisiones/WP-S30.md).
- Un export armado en campaña y visto sin JavaScript después de la fecha sigue mostrando ofertas. No se corrige con código: se resuelve republicando la tienda ([publicar-tienda.md](../runbooks/publicar-tienda.md)).

## Contexto del bloque

Confirmación en `order-confirmation.tsx`; aviso en `use-ended-notice.ts` y `offers-ended.tsx`.
