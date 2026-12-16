# WP-E18 — Pulido del admin: estados, formatos y foco

**Estado:** ☑ hecho · **Bloque:** E · **Depende de:** E15, E16, E17, E17b, E17c · [Índice](../backlog.md)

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

## Resolución

- Solo presentación: sin migraciones, sin API, sin permisos ni cálculos; ningún importe cambió de formato.
- Estados: `components/feedback/QueryStatus.tsx` (`QueryStatus`, `LoadingNotice`, `EmptyNotice`, `ErrorNotice`, `PageLoading`) reemplaza los «Cargando…», vacíos y errores sueltos de todas las pantallas; el error trae «Reintentar» y, si el servidor lo mandó, el código de la petición (`error.data.requestId`).
- Formatos: ya no quedaban `toLocale*` sueltos; las tres copias de «o guion» pasaron a `packages/ui/format/orDash.ts` y una regla de lint (`no-restricted-syntax`, admin y storefront) prohíbe `toLocale*String` e `Intl.NumberFormat/DateTimeFormat` fuera de `packages/ui`.
- `Dialog` y `Sheet`: animaciones con `data-[state=…]` (estaban muertas); «Cerrar» fijo (`sticky`, 0 de alto, último en el DOM para no robar el foco inicial); pies apilados en el orden del DOM (Cancelar arriba, acción abajo), así Tab sigue al orden visual.
- Menú: etiqueta con `Tooltip` (Radix) al enfocar o apuntar con el menú contraído, sombra en el borde que indica que hay más para scrollear («Administración», «Contabilidad»).
- Corte táctil de 44 px de `Button`, `Select`, campos y enlaces: de 640 a 768 px (`max-md`), el mismo que las tarjetas. Sin humo en la franja 640–767 px (solo se mide a 360 y 1280 px): va a E18b.
- WCAG 2.5.3: el nombre accesible contiene el rótulo visible (sourcing, recepción, gastos de la línea, seña, «Iniciar todas», lote de la unidad, venta rápida); los e2e y tests se ajustaron juntos. «Guardar borrador» del depósito a todo el ancho a 360 px.
- `th` de nombre de fila en `font-semibold` (GoodsReceipt, Receiving, Users): es lo declarado en `CardTableCell`; el cambio de E17c queda como decisión de diseño.
- `expectResponsive` mide ahora «Cerrar» alcanzable con el diálogo scrolleado al final y el orden de Tab de cada diálogo.
- Humo: 67 de 67 en escritorio y celular (entorno propio). WP-E12 sigue abierto: faltan cmdk y el QR de MFA. Nuevo: [WP-E18b](../WP-E18b.md).
- PR: [#169](https://github.com/josediaz33/joda/pull/169).
