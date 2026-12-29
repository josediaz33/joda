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

  useEffect(() => {
    allowed.current = reachable;
  });

  useEffect(() => {
    // Tras recargar en un paso avanzado los datos ya no están: se vuelve a la primera entrada.
    const saved = stepOf(window.history.state);
    if (saved > 1) window.history.go(1 - saved);

    function onPopState(event: PopStateEvent) {
      // `null`: cambió solo el ancla («Saltar al contenido»), no el paso.
      if (!event.state) return;
      const wanted = stepOf(event.state);
      const target = allowed.current(wanted);
      if (target === wanted) setStep(wanted);
      else window.history.go(target - wanted);
    }
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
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
      if (target < step) window.history.go(target - step);
    },
  };
}
