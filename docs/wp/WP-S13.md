# WP-S13 — Buscador y movimiento

**Estado:** ☐ pendiente · **Bloque:** S · **Depende de:** S11 · **Nivel:** NORMAL · [Índice](../backlog.md)

## Paquete

Buscador en vivo y movimiento de la tienda.

## Criterio de aceptación

- Resultados al escribir, con foto, marca, nombre y precio; tolera tildes y errores de tipeo; sugerencias al enfocar; teclado completo; pantalla completa en celular; el índice se carga al enfocar.
- Movimiento (skills impeccable y ui-ux-pro-max): slider fluido, cambio de foto y precio al elegir formato, confirmación al agregar, contador de la bolsa, aparición suave de secciones, transición de tarjeta a ficha.
- Librerías permitidas: Embla, MiniSearch y Motion con LazyMotion. Primero CSS y View Transitions. Actualizar DESIGN.md y frontend-spec.md.
- Respeta `prefers-reduced-motion` y no baja los mínimos de Lighthouse.

## Contexto del bloque

Respeta [ADR-027](../adr/027-storefront-temporada.md) (sitio estático, repo público: sin datos personales, costos ni cantidades). La maqueta `joda-images/03-maqueta` define secciones, orden, textos e imágenes; el diseño es el de la tienda actual (`apps/storefront/DESIGN.md`).
