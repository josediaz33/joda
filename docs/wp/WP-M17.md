# WP-M17 — Probar el foco de las acciones del admin en un…

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** E05b, C08e · [Índice](../backlog.md)

## Paquete

Probar el foco de las acciones del admin en un navegador real

## Criterio de aceptación

Hallazgo de las revisiones cruzadas de #94 y #100. Las pantallas de categorías y de catálogo devuelven el foco tras una acción (el botón se deshabilita, o desaparece, al releer la lista), pero jsdom no evalúa CSS ni garantiza el orden de render y de las notificaciones de React Query que tiene un navegador: el arreglo funciona en las pruebas y no está verificado donde importa. El criterio: una prueba de extremo a extremo (Playwright, `docs/frontend-spec.md` §10) que haga subir una categoría, ocultarla y activar un producto con el teclado, y compruebe `document.activeElement` y que el anillo de foco se ve (no `outline-style: none`); si el orden resulta frágil, el refoco se ata al cambio de datos y no a un `setState` posterior a `await refresh()`
