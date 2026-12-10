# WP-E16 — Venta rápida de mostrador

**Estado:** ☐ pendiente · **Bloque:** E · **Depende de:** E14, E08 · [Índice](../backlog.md)

## Paquete

Una sola pantalla para la venta de mostrador más frecuente, sobre la API de ventas que ya existe.

## Criterio de aceptación

- Buscar producto, cantidad, cliente opcional, medio de pago y confirmar, sin salir de la pantalla.
- Usa los procedimientos y esquemas de `packages/contracts` que ya usa `/ventas/nueva`; sin migraciones ni procedimientos de escritura nuevos. El precio y el total los decide el servidor.
- La confirmación manda `Idempotency-Key` y la reutiliza al reintentar (`docs/api-conventions.md` §5, WP-E13).
- Agrega su entrada «Venta rápida» al grupo «Ventas» en `apps/admin/src/navigation.ts`, su ruta con `Guard` en `App.tsx` y su chunk en `scripts/check-route-chunks.mjs`.
- Nivel CRÍTICO (dinero). El admin se usa desde el celular y la computadora: responsivo de 360 px a escritorio, tablas que pasan a tarjetas en pantallas angostas, objetivos táctiles de 44 px como mínimo, formularios de una columna en el celular y sin scroll horizontal de página (`docs/frontend-spec.md` §3.4 y §7).
- El PR trae capturas antes y después a 360 px y a 1280 px (en una rama `capturas/`, no en la del PR), solo con datos de muestra.
