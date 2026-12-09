# WP-M17 — Probar el foco de las acciones del admin en un…

**Estado:** ☑ hecho · **Bloque:** C · **Depende de:** E05b, C08e · [Índice](../../backlog.md)

## Paquete

Probar el foco de las acciones del admin en un navegador real

## Criterio de aceptación

Hallazgo de las revisiones cruzadas de #94 y #100. Las pantallas de categorías y de catálogo devuelven el foco tras una acción (el botón se deshabilita, o desaparece, al releer la lista), pero jsdom no evalúa CSS ni garantiza el orden de render y de las notificaciones de React Query que tiene un navegador: el arreglo funciona en las pruebas y no está verificado donde importa. El criterio: una prueba de extremo a extremo (Playwright, `docs/frontend-spec.md` §10) que haga subir una categoría, ocultarla y activar un producto con el teclado, y compruebe `document.activeElement` y que el anillo de foco se ve (no `outline-style: none`); si el orden resulta frágil, el refoco se ata al cambio de datos y no a un `setState` posterior a `await refresh()`

## Resolución

**Resolución (M17, 2026-12-09, solo e2e, sin código de producto).**

- `e2e/specs/foco.spec.ts`: con el teclado (foco por script y Enter) sube una categoría, la baja, la oculta y la muestra; y activa un producto en borrador. Después de cada acción comprueba `toBeFocused()` sobre el elemento esperado y que el foco se vea (`e2e/helpers/focus.ts`: `:focus-visible` y, o un contorno que no sea `outline-style: none`, o un anillo de sombra).
- El orden de render y de notificaciones de React Query resultó NO frágil en Chromium: los `setPendingFocus` / `setRefocus` posteriores a `await refresh()` funcionan, así que no se cambió el código de las pantallas.
- Los botones de `@joda/ui` dibujan el foco con `ring` (sombra) y `outline-none`: se ve, pero en modo de alto contraste (`forced-colors`) las sombras se descartan. Queda anotado como posible pulido (`outline-hidden`), fuera de este WP.
- Datos: las dos categorías raíz sembradas (el spec las deja como estaban, también si se corta) y un accesorio que crea por la API, que `archiveSmokeProducts` archiva (ahora barre también los activos).
- Corrido en un entorno propio (`pnpm dev:setup` con puertos 55719/56719+): foco.spec y catalog.spec en verde.
- PR pendiente de número
