"use client";
// Entrada en cascada de los resultados (WP-S28). Web Animations: corre una vez por vista (al abrir,
// al llegar el índice o al pasar de no tener texto a tenerlo), no con cada letra, y no con «menos
// movimiento». `fill: "backwards"`: al terminar no queda ningún estilo puesto.
import { useLayoutEffect, type RefObject } from "react";

/** El último no empieza más tarde que esto. */
export const CASCADE_MAX_DELAY = 240;
const STEP = 40;

/** `view` vacío: nada a la vista. */
export function useCascade(list: RefObject<HTMLElement | null>, view: string) {
  useLayoutEffect(() => {
    if (!view || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    list.current?.querySelectorAll('[role="option"]').forEach((option, index) => {
      option.animate?.(
        [
          { opacity: 0, transform: "translateY(8px)" },
          { opacity: 1, transform: "none" },
        ],
        {
          duration: 200,
          delay: Math.min(index * STEP, CASCADE_MAX_DELAY),
          easing: "cubic-bezier(0.16, 1, 0.3, 1)",
          fill: "backwards",
        },
      );
    });
  }, [list, view]);
}
