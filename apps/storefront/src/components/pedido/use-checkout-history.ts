"use client";
import { useEffect, useRef, useState } from "react";
import type { CheckoutStep } from "@/lib/cart/checkout-steps";

// En `history.state` viaja SOLO el número de paso: los datos de la clienta quedan en memoria (WP-S21).
const KEY = "checkoutStep";

function stepOf(state: unknown): CheckoutStep {
  const value = (state as Record<string, unknown> | null)?.[KEY];
  return value === 2 || value === 3 ? value : 1;
}

/**
 * El paso actual, atado al historial: cada avance suma una entrada y «atrás» vuelve al paso
 * anterior. La cantidad de entradas propias es siempre `paso - 1`.
 */
export function useCheckoutHistory(reachable: (wanted: CheckoutStep) => CheckoutStep) {
  const [step, setStep] = useState<CheckoutStep>(1);
  const allowed = useRef(reachable);
  // Hay un retroceso pedido que todavía no llegó: otro pasaría de largo y sacaría de la página.
  const leaving = useRef(false);

  useEffect(() => {
    allowed.current = reachable;
  });

  useEffect(() => {
    // Tras recargar en un paso avanzado los datos ya no están: se vuelve a la primera entrada.
    const saved = stepOf(window.history.state);
    if (saved > 1) window.history.go(1 - saved);

    // Un ancla («Saltar al contenido») sumaría una entrada ajena y la cuenta `paso - 1` dejaría de
    // valer: se mueve el foco sin tocar el historial.
    function onAnchorClick(event: MouseEvent) {
      const link = (event.target as Element).closest?.<HTMLAnchorElement>('a[href^="#"]');
      const target = link && document.getElementById(link.hash.slice(1));
      if (!target) return;
      event.preventDefault();
      target.tabIndex = -1;
      target.focus({ preventScroll: true });
      target.scrollIntoView?.();
    }
    document.addEventListener("click", onAnchorClick);

    function onPopState(event: PopStateEvent) {
      leaving.current = false;
      // `null`: cambió solo el ancla escrita en la dirección, no el paso.
      if (!event.state) return;
      const wanted = stepOf(event.state);
      const target = allowed.current(wanted);
      if (target === wanted) setStep(wanted);
      else window.history.go(target - wanted);
    }
    window.addEventListener("popstate", onPopState);
    return () => {
      document.removeEventListener("click", onAnchorClick);
      window.removeEventListener("popstate", onPopState);
    };
  }, []);

  return {
    step,
    advance() {
      if (step === 3) return;
      const next = (step + 1) as CheckoutStep;
      window.history.pushState({ ...window.history.state, [KEY]: next }, "");
      setStep(next);
    },
    goBackTo(target: CheckoutStep) {
      if (target >= step || leaving.current) return;
      leaving.current = true;
      window.history.go(target - step);
    },
  };
}
