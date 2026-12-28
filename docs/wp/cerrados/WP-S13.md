# WP-S13 — Buscador y movimiento

**Estado:** ☑ hecho · **Bloque:** S · **Depende de:** S11 · **Nivel:** NORMAL · [Índice](../../backlog.md)

## Paquete

Buscador en vivo y movimiento de la tienda.

## Criterio de aceptación

- Resultados al escribir, con foto, marca, nombre y precio; tolera tildes y errores de tipeo; sugerencias al enfocar; teclado completo; pantalla completa en celular; el índice se carga al enfocar.
- Movimiento (skills impeccable y ui-ux-pro-max): slider fluido, cambio de foto y precio al elegir formato, confirmación al agregar, contador de la bolsa, aparición suave de secciones, transición de tarjeta a ficha.
- Librerías permitidas: Embla, MiniSearch y Motion con LazyMotion. Primero CSS y View Transitions. Actualizar DESIGN.md y frontend-spec.md.
- Respeta `prefers-reduced-motion` y no baja los mínimos de Lighthouse.

## Resolución

- Buscador: `/buscador-index.json` estático (lista blanca auditada), MiniSearch diferido al enfocar, combobox ARIA, pantalla completa en celular; precio y vencimiento de oferta iguales al resto.
- Movimiento: Embla solo en el slider (mejora progresiva); CSS, Web Animations y View Transitions para lo demás; Motion no hizo falta. Todo se apaga con «menos movimiento».
- Ningún producto tiene más de una foto: la foto no cambia al elegir formato. La skill «impeccable» no está instalada; se usó ui-ux-pro-max (su referencia rápida: el buscador en Python no corre en esta máquina).
- Pendiente, sin fila propia (el índice está en su tope): foto por formato. Cumple si el catálogo publica una foto real por formato y la tarjeta y la ficha la cambian al elegir; nunca imágenes generadas.
- Decisiones: [decisiones/WP-S13.md](../../decisiones/WP-S13.md). PR: [#194](https://github.com/josediaz33/joda/pull/194).
