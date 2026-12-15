# WP-E18 — Pulido del admin: estados, formatos y foco

**Estado:** ☐ pendiente · **Bloque:** E · **Depende de:** E15, E16, E17, E17b, E17c · [Índice](../backlog.md)

## Paquete

Coherencia entre pantallas una vez hechas las anteriores.

## Criterio de aceptación

- Estados vacío, cargando y error iguales en todas las pantallas, con acción de reintento donde aplique.
- Montos, cantidades y fechas solo desde `packages/ui/format`, con el mismo criterio en todas las pantallas.
- Foco visible y recorrido completo con teclado en las operaciones frecuentes (`docs/frontend-spec.md` §7).
- Relación con [WP-E12](WP-E12.md): E18 cubre foco y teclado de las pantallas existentes; la paleta de comandos (cmdk) y el código QR de la inscripción de MFA siguen siendo de E12. Si E18 deja resuelta la parte de foco y teclado de E12, anotarlo allá.
- El PR trae capturas antes y después a 360 px y a 1280 px (en una rama `capturas/`, no en la del PR), solo con datos de muestra.

## Notas

De la revisión de WP-E14 (#161):

- Las animaciones del `Sheet` y del `Dialog` (`packages/ui`) están muertas: usan las variantes `data-open`/`data-closed` y Radix emite `data-state`.
- Con el menú contraído, quien navega con teclado no ve ninguna etiqueta (solo `title`, que aparece con el puntero).
- A 1280×800 «Contabilidad» queda bajo el pliegue del menú sin indicio de que hay scroll.

De la revisión de WP-E17 (#165):

- Los pies de diálogo del celular usan `flex-col-reverse` (el botón principal arriba): el orden visual y el orden de Tab quedan invertidos. Revisarlo y decidir si el orden del DOM debe seguir al visual.
- El botón «Cerrar» del `DialogContent` (`packages/ui`) es `absolute`: en un diálogo largo con scroll se va con el contenido y deja de verse. Dejarlo fijo (sticky) o repetir un cierre en el pie.

De la revisión de WP-E17b (#167):

- Entre 640 y 767 px las pantallas ya son tarjetas pero los botones `sm` (y los de `xs`) miden 28 px: el mínimo de 44 px del `Button` (`packages/ui`) corta en `max-sm` (640 px). Alinear el corte táctil con el de las tarjetas (768 px) o subir el alto del botón `sm` en esa franja.
