// WP-E17. Clases del celular que comparten las pantallas. El corte `max-sm` es el mismo que ya
// usa `Button` en packages/ui para su mínimo de 44 px (docs/frontend-spec.md §7).

/** Campos: 44 px de alto y letra de 16 px (con menos, iOS acerca la pantalla al enfocar). */
export const TOUCH_FIELD = "max-sm:min-h-11 max-sm:text-base";

/** Enlaces sueltos (no los que van dentro de un párrafo). */
export const TOUCH_LINK =
  "underline max-sm:inline-flex max-sm:min-h-11 max-sm:min-w-11 max-sm:items-center";

/** Encabezado de diálogo: deja libre el botón «Cerrar» y no aplasta un título de dos líneas. */
export const DIALOG_HEADER = "pr-10 *:data-[slot=dialog-title]:leading-snug";
