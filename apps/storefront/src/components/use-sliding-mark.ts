"use client";
// Marca que se desliza hasta la opción elegida (WP-S27, Mj6): mide el `.is-selected` de la lista.
// Sin JavaScript no hay marca y cada opción conserva su propio estilo de elegida.
import { useLayoutEffect, useRef, useState, type CSSProperties } from "react";

export function useSlidingMark(selected: string) {
  const list = useRef<HTMLDivElement>(null);
  const [mark, setMark] = useState<CSSProperties | null>(null);
  useLayoutEffect(() => {
    const node = list.current;
    if (!node) return;
    const measure = () => {
      const option = node.querySelector<HTMLElement>(".is-selected");
      if (!option) return;
      setMark({
        transform: `translate(${option.offsetLeft}px, ${option.offsetTop}px)`,
        width: option.offsetWidth,
        height: option.offsetHeight,
      });
    };
    measure();
    if (!("ResizeObserver" in window)) return;
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [selected]);
  return { list, mark };
}
