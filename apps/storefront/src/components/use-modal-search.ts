"use client";
// En celular el buscador abierto ocupa la pantalla y se comporta como un diálogo (WP-S13): «atrás»
// lo cierra sin salir de la página y el resto queda inerte para el teclado y el lector de pantalla.
import { useEffect, useRef, useSyncExternalStore, type RefObject } from "react";

/** El mismo corte que la regla de pantalla completa de `globals.css`. */
const SMALL_SCREEN = "(max-width: 700px)";

function subscribe(onChange: () => void) {
  const media = window.matchMedia?.(SMALL_SCREEN);
  media?.addEventListener?.("change", onChange);
  return () => media?.removeEventListener?.("change", onChange);
}

export function useSmallScreen(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia?.(SMALL_SCREEN).matches ?? false,
    () => false,
  );
}

/** Marca inerte todo lo que no es `element`: sus hermanos y los de cada ancestro. */
function inertOutside(element: HTMLElement | null): Element[] {
  const inerted: Element[] = [];
  for (let node = element; node && node !== document.body; node = node.parentElement) {
    for (const sibling of node.parentElement?.children ?? []) {
      if (sibling === node || sibling.hasAttribute("inert")) continue;
      sibling.setAttribute("inert", "");
      inerted.push(sibling);
    }
  }
  return inerted;
}

/**
 * Mientras `modal`, suma una entrada al historial (misma URL) y la quita al cerrar. Devuelve la
 * función que se llama antes de navegar: entrega la entrada para que el destino la reemplace.
 */
export function useModalSearch(modal: boolean, box: RefObject<HTMLElement | null>) {
  const pushed = useRef(false);

  useEffect(() => {
    if (!modal) return;
    window.history.pushState({ ...window.history.state, jodaSearch: true }, "");
    pushed.current = true;
    const onPopState = () => {
      pushed.current = false;
    };
    window.addEventListener("popstate", onPopState);
    const inerted = inertOutside(box.current);
    return () => {
      window.removeEventListener("popstate", onPopState);
      for (const element of inerted) element.removeAttribute("inert");
      // Solo se vuelve atrás si la entrada actual es la que puso el buscador.
      if (pushed.current && window.history.state?.jodaSearch) window.history.back();
      pushed.current = false;
    };
  }, [modal, box]);

  return function takeEntry() {
    const had = pushed.current;
    pushed.current = false;
    return had;
  };
}
