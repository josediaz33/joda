"use client";
import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Estado de las flechas de una fila de una sola línea (`scroll-snap`). El desplazamiento con el dedo
 * es nativo; las flechas avanzan una pantalla. `key` cambia cuando cambia el contenido de la fila.
 */
export function useRail<T extends HTMLElement>(key: string) {
  const ref = useRef<T>(null);
  const [edges, setEdges] = useState({ start: true, end: true });

  const measure = useCallback(() => {
    const element = ref.current;
    if (!element) return;
    setEdges({
      start: element.scrollLeft <= 1,
      end: element.scrollLeft + element.clientWidth >= element.scrollWidth - 1,
    });
  }, []);

  useEffect(() => {
    ref.current?.scrollTo({ left: 0 });
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [key, measure]);

  const move = (direction: 1 | -1) => {
    const element = ref.current;
    if (!element) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    element.scrollBy({
      left: direction * element.clientWidth,
      behavior: reduced ? "auto" : "smooth",
    });
  };

  return { ref, onScroll: measure, atStart: edges.start, atEnd: edges.end, move };
}
