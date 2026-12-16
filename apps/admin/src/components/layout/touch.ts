// WP-E17, WP-E18. Clases del celular que comparten las pantallas. El corte táctil es `max-md`
// (768 px): el mismo que pasa las tablas a tarjetas y el que usa `Button` en packages/ui para su
// mínimo de 44 px (docs/frontend-spec.md §7). Entre 640 y 767 px ya es una pantalla táctil.

/** Campos: 44 px de alto y letra de 16 px (con menos, iOS acerca la pantalla al enfocar). */
export const TOUCH_FIELD = "max-md:min-h-11 max-md:text-base";

/** Enlaces sueltos (no los que van dentro de un párrafo). */
export const TOUCH_LINK =
  "underline max-md:inline-flex max-md:min-h-11 max-md:min-w-11 max-md:items-center";

/** Encabezado de diálogo: deja libre el botón «Cerrar» y no aplasta un título de dos líneas. */
export const DIALOG_HEADER = "pr-10 *:data-[slot=dialog-title]:leading-snug";
