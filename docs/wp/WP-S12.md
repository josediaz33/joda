# WP-S12 — Ofertas y combos

**Estado:** ☐ pendiente · **Bloque:** S · **Depende de:** S11 · **Nivel:** CRÍTICO (precios) · [Índice](../backlog.md)

## Paquete

Secciones 05 (oferta activa) y 06 (combos de decants) del inicio.

## Criterio de aceptación

- Las 32 ofertas de «JODA Ofertas de Navidad 2026.pdf» (antes y ahora) en un archivo de configuración fácil de ampliar; listar las que no existan en el catálogo.
- Vigencia configurable, hasta el 31/12/2026 23:59. Otra campaña reutiliza el diseño con otro texto, imagen, fechas y productos.
- «Hasta X % OFF»: X es el mayor descuento vigente, calculado.
- El precio de oferta es el mismo en inicio, ficha, buscador, bolsa y WhatsApp, y vuelve al normal al vencer, también en una bolsa guardada.
- Combos según ESTRUCTURA.md, agregables a la bolsa y detallados en WhatsApp; `visible: false` hasta que José confirme los precios.
- Al haber destino: enlaces «Combos» y «Navidad» en el menú con su estilo actual (única excepción autorizada sobre la cabecera), botones del slide de Navidad y su texto de la maqueta (`config/home.ts`).
- Componentes: las ofertas usan la tarjeta actual en `ProductRow` (solo suman precio anterior y ahorro); los combos, una variante de la tarjeta.
- Pendiente anotado de S11, sección 09 (Clientes e Instagram): no se renderiza; se suma cuando José entregue reseñas con permiso y posts reales.

## Contexto del bloque

Respeta [ADR-027](../adr/027-storefront-temporada.md) (sitio estático, repo público: sin datos personales, costos ni cantidades). La maqueta `joda-images/03-maqueta` define secciones, orden, textos e imágenes; el diseño es el de la tienda actual (`apps/storefront/DESIGN.md`).
