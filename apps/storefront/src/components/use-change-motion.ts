"use client";
// Movimiento corto al cambiar un valor (WP-S13): precio al elegir formato, contador de la bolsa.
// Web Animations: no cambia el DOM ni el tamaño de nada, y no corre con «menos movimiento».
import { useEffect, useRef } from "react";

export type Motion = { keyframes: Keyframe[]; duration: number };

export const PRICE_SWAP: Motion = {
  keyframes: [
    { opacity: 0.2, transform: "translateY(4px)" },
    { opacity: 1, transform: "none" },
  ],
  duration: 220,
};

export const COUNT_BUMP: Motion = {
  keyframes: [{ transform: "scale(1)" }, { transform: "scale(1.4)" }, { transform: "scale(1)" }],
  duration: 340,
};

/** `value: null` es «todavía no se sabe»: pasar de ahí a un valor no anima. */
export function useChangeMotion<T extends HTMLElement, V extends string | number = string>(
  value: V | null,
  motion: Motion,
  when: (before: V, after: V) => boolean = () => true,
  /** Espera antes de moverse (el contador salta cuando la foto llega a la bolsa, WP-S27). */
  delay: () => number = () => 0,
) {
  const ref = useRef<T>(null);
  const previous = useRef(value);
  useEffect(() => {
    const before = previous.current;
    previous.current = value;
    if (before === null || value === null || before === value || !when(before, value)) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    ref.current?.animate?.(motion.keyframes, {
      duration: motion.duration,
      delay: delay(),
      easing: "cubic-bezier(0.16, 1, 0.3, 1)",
    });
    // Solo el cambio de `value` anima: `motion`, `when` y `delay` son constantes de quien llama.
  }, [value]);
  return ref;
}
