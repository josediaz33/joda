"use client";
import { useEffect, useRef, useState } from "react";

/**
 * Cuándo mostrar el aviso de campaña terminada (WP-S30): venció con las ofertas en pantalla, o se llegó
 * por `#ofertas` a una página cuyo HTML todavía las traía. Nunca al entrar al inicio sin más.
 */
export function useEndedNotice(active: boolean, endsAt: number | null): boolean {
  const seen = useRef(false);
  const [shown, setShown] = useState(false);

  useEffect(() => {
    if (endsAt === null || Date.now() <= endsAt) {
      if (active) seen.current = true;
      setShown(false);
      return;
    }
    const check = () => setShown(seen.current || window.location.hash === "#ofertas");
    check();
    window.addEventListener("hashchange", check);
    return () => window.removeEventListener("hashchange", check);
  }, [active, endsAt]);

  // El navegador no pudo saltar al ancla: cuando llegó, la sección estaba oculta.
  useEffect(() => {
    if (shown && window.location.hash === "#ofertas") {
      document.getElementById("ofertas")?.scrollIntoView();
    }
  }, [shown]);

  return shown;
}
