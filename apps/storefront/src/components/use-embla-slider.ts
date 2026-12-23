"use client";
// Embla para el slider del inicio (WP-S13): mejora progresiva sobre la fila con `scroll-snap`. Se
// carga después de pintar; sin él (o con «menos movimiento») queda el desplazamiento nativo.
import { useEffect, useRef } from "react";
import type { EmblaCarouselType } from "embla-carousel";

export function useEmblaSlider(count: number, onSelect: (index: number) => void) {
  const viewport = useRef<HTMLDivElement>(null);
  const embla = useRef<EmblaCarouselType | null>(null);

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
        // La diapositiva que se estaba viendo se conserva al pasar de un modo al otro.
        const startIndex = rail.clientWidth ? Math.round(rail.scrollLeft / rail.clientWidth) : 0;
        rail.scrollLeft = 0;
        node.classList.add("is-embla");
        const api = EmblaCarousel(node, { loop: true, duration: 30, startIndex });
        api.on("select", () => onSelect(api.selectedScrollSnap()));
        embla.current = api;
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
