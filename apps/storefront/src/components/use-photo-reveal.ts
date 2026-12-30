"use client";
// Carga de las fotos de las tarjetas (WP-S25, MEJORAS-UI §5.5): silueta del mismo tamaño y fundido al
// cargar, de izquierda a derecha. Lo que ya está cargado (o en caché) no se toca; lo prioritario o
// visible al entrar no se funde ni se escalona (empeora el LCP). Sin JavaScript no se marca nada y las
// fotos se ven. Solo CSS y Web Animations: el tamaño del marco no cambia nunca.
import { useEffect, type RefObject } from "react";

export type PhotoPlan = "none" | "skeleton" | "fade";

type Box = { top: number; bottom: number; left: number; right: number };

export function photoPlan({
  loaded,
  priority,
  reduced,
  box,
  viewport,
}: {
  loaded: boolean;
  priority: boolean;
  reduced: boolean;
  box: Box;
  viewport: { width: number; height: number };
}): PhotoPlan {
  if (loaded) return "none";
  const visible =
    box.bottom > 0 && box.right > 0 && box.top < viewport.height && box.left < viewport.width;
  return priority || visible || reduced ? "skeleton" : "fade";
}

export const STAGGER_MS = 80;
const MAX_STEPS = 4;

/** Demora según la columna que ocupa la foto en la pantalla, con un tope. */
export function staggerDelay(left: number, width: number): number {
  if (width <= 0) return 0;
  return Math.min(Math.max(Math.round(left / width), 0), MAX_STEPS) * STAGGER_MS;
}

/** Marca el marco (`data-foto`) mientras su foto no llegó. `src` vuelve a evaluar al cambiar la foto. */
export function usePhotoReveal(
  frame: RefObject<HTMLElement | null>,
  src: string | undefined,
  priority = false,
) {
  useEffect(() => {
    const element = frame.current;
    const image = element?.querySelector("img");
    if (!element || !image || image.complete || !("IntersectionObserver" in window)) return;
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? true;
    let plan: PhotoPlan | null = null;
    const done = () => {
      observer.disconnect();
      delete element.dataset.foto;
      delete element.dataset.brillo;
      if (plan !== "fade" || !image.naturalWidth) return;
      const { left, width } = element.getBoundingClientRect();
      image.animate?.(
        [
          { opacity: 0, transform: "translateY(8px)" },
          { opacity: 1, transform: "none" },
        ],
        {
          duration: 360,
          delay: staggerDelay(left, width),
          easing: "cubic-bezier(0.16, 1, 0.3, 1)",
          fill: "backwards",
        },
      );
    };
    // El observador entrega la posición sin forzar el layout: con decenas de tarjetas, medir y marcar
    // una por una en el efecto recalcula la página en cada una.
    // Sigue observando hasta que llega la foto: el brillo solo corre mientras la silueta está a la
    // vista (decenas de animaciones fuera de pantalla cuestan cuadros en un celular).
    const observer = new IntersectionObserver((entries) => {
      const entry = entries.at(-1);
      if (!entry) return;
      plan ??= photoPlan({
        loaded: image.complete,
        priority,
        reduced,
        box: entry.boundingClientRect,
        viewport: { width: window.innerWidth, height: window.innerHeight },
      });
      if (plan === "none") return;
      element.dataset.foto = plan;
      element.toggleAttribute("data-brillo", entry.isIntersecting);
    });
    observer.observe(element);
    image.addEventListener("load", done, { once: true });
    image.addEventListener("error", done, { once: true });
    return () => {
      observer.disconnect();
      image.removeEventListener("load", done);
      image.removeEventListener("error", done);
      delete element.dataset.foto;
      delete element.dataset.brillo;
    };
  }, [frame, src, priority]);
}
