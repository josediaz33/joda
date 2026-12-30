# WP-S27 — Ficha y agregar a la bolsa

**Estado:** ☐ pendiente · **Bloque:** S · **Depende de:** S26 · **Nivel:** NORMAL · [Índice](../backlog.md)

## Paquete

Ficha de producto (`Mj6`) y agregar a la bolsa (`Mj3`), `MEJORAS-UI.md` §5.

## Criterio de aceptación

- El recuadro del formato elegido se desliza; se mantiene el precio por ml.
- Barra fija con foto, nombre, formato, precio y «Agregar» cuando el botón principal sale de la pantalla; no tapa el pie, respeta el área segura y para «Consultar precio» lleva a WhatsApp.
- Al agregar: el botón se hunde, la foto vuela a la bolsa (`aria-hidden`), salta el contador y aparece «Agregado a tu bolsa · Ver bolsa» (`DsEstados`), que se va solo, se pausa con mouse o foco, no roba el foco y no se anuncia dos veces.
- Solo CSS y Web Animations; con `prefers-reduced-motion` no hay vuelo.

## Contexto del bloque

Mejoras de interfaz aprobadas (`joda-images/03-maqueta/MEJORAS-UI.md`); el sistema de color, íconos y avisos viene de [S24](cerrados/WP-S24.md).
