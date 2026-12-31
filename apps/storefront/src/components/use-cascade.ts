"use client";
// Entrada en cascada de los resultados (WP-S28). Web Animations: mientras el buscador está abierto
// corre una sola vez para lo sugerido y una para los resultados (no con cada letra, ni al volver de
// «sin resultados» o al vaciar), y no con «menos movimiento». `fill: "backwards"`: al terminar no
// queda ningún estilo puesto.
import { useLayoutEffect, useRef, type RefObject } from "react";

/** El último no empieza más tarde que esto. */
export const CASCADE_MAX_DELAY = 240;
const STEP = 40;

/** `view` vacío: nada que hacer entrar. */
export function useCascade(list: RefObject<HTMLElement | null>, open: boolean, view: string) {
  const shown = useRef(new Set<string>());
  useLayoutEffect(() => {
    if (!open) return shown.current.clear();
    if (!view || shown.current.has(view)) return;
    shown.current.add(view);
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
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
  }, [list, open, view]);
}
