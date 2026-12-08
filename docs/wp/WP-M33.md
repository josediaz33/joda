# WP-M33 — Decisiones provisionales por debajo de 60 KB

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** — · [Índice](../backlog.md)

## Paquete

`docs/decisiones-provisionales.md` pesa 159 KB, por encima del presupuesto de lectura de 60 KB

## Criterio de aceptación

Cada archivo de decisiones pesa menos de 60 KB (`wc -c`). Se logra partiéndolo o archivando las filas de bloques cerrados, a elección del desarrollo y registrado en el PR. Ninguna decisión se pierde, y el índice dice dónde está cada una. `pnpm check:decisiones` pasa sobre cada archivo que contenga filas (el chequeo acepta una ruta por parámetro). `pnpm format:check` queda en verde.
