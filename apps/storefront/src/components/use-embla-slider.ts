"use client";
// Embla para el slider del inicio (WP-S13): mejora progresiva sobre la fila con `scroll-snap`. Se
// carga después de pintar; sin él (o con «menos movimiento») queda el desplazamiento nativo.
import { useEffect, useRef } from "react";
import type { EmblaCarouselType } from "embla-carousel";

export function useEmblaSlider(count: number, current: number, onSelect: (index: number) => void) {
  const viewport = useRef<HTMLDivElement>(null);
  const embla = useRef<EmblaCarouselType | null>(null);
  const shown = useRef(current);

  useEffect(() => {
    shown.current = current;
  }, [current]);

  useEffect(() => {
    if (
      count < 2 ||
      !("IntersectionObserver" in window) ||
      !("ResizeObserver" in window) ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    )
      return;
    let cancelled = false;
    void import("embla-carousel").then(
      ({ default: EmblaCarousel }) => {
        const node = viewport.current;
        const rail = node?.firstElementChild as HTMLElement | null | undefined;
        if (cancelled || !node || !rail) return;
        rail.scrollLeft = 0;
        node.classList.add("is-embla");
        // Se rearma en la diapositiva que se estaba viendo (también si venció alguna).
        const api = EmblaCarousel(node, { loop: true, duration: 30, startIndex: shown.current });
        api.on("select", () => onSelect(api.selectedScrollSnap()));
        embla.current = api;
        onSelect(api.selectedScrollSnap());
      },
      () => undefined,
    );
    return () => {
      cancelled = true;
      embla.current?.destroy();
      embla.current = null;
      viewport.current?.classList.remove("is-embla");
    };
  }, [count, onSelect]);

  return { viewport, embla };
}
