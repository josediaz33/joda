# WP-E18b — Humo a 700 px y anuncio de los estados «Cargando»

**Estado:** ☐ pendiente · **Bloque:** E · **Depende de:** E18 · **Nivel:** NORMAL · [Índice](../backlog.md)

## Paquete

Dos huecos que dejó [WP-E18](cerrados/WP-E18.md) por no ser baratos de cerrar de paso.

## Criterio de aceptación

- El humo corre también a 700 px (tableta vertical o celular girado, entre 640 y 767 px): E18 llevó el corte táctil de 44 px a 768 px (`max-md`), pero el humo solo mide 360 y 1280 px, así que esa franja no está comprobada por ningún spec. Un tercer proyecto de Playwright (o un viewport por spec) con `expectResponsive`.
- Los textos «Cargando…» (`LoadingNotice`, `apps/admin/src/components/feedback/QueryStatus.tsx`) se anuncian a quien usa lector de pantalla sin duplicar los `role="status"` que varias pantallas ya tienen en un `sr-only`: unificar en una sola región viva por pantalla.
- `ErrorNotice` no restituye el foco al reintentar (el botón «Reintentar» desaparece al volver a cargar).
- La regla de lint contra el formateo suelto se esquiva con `Intl.NumberFormat` sin `new`, desestructurado, `x["toLocaleString"]`, `Intl.PluralRules` y `Intl.RelativeTimeFormat`: cubrirlos.
- Radix duplica la etiqueta del menú contraído (`aria-describedby` más el texto `sr-only` del enlace).
