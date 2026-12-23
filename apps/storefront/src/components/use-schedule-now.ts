"use client";
import { useCallback, useEffect, useState } from "react";
import type { ScheduleWindow } from "@/config/home";
import { nextBoundary } from "@/lib/home/schedule";

/** Tope de `setTimeout` (unos 24 días). */
const MAX_DELAY = 2_147_483_647;

/**
 * La hora con la que se evalúan las vigencias. El HTML estático se arma con la del build; en el
 * navegador pasa a la real y vuelve a actualizarse cuando algo empieza o vence, con la pestaña
 * abierta, y al volver a ella.
 */
export function useScheduleNow(windows: readonly ScheduleWindow[], buildTime: number) {
  const [state, setState] = useState({ now: buildTime, live: false });
  const refresh = useCallback(() => {
    const now = Date.now();
    setState({ now, live: true });
    return now;
  }, []);
  // La lista se compara por contenido: cada render arma un array nuevo.
  const key = JSON.stringify(windows.map((window) => [window.startsAt, window.endsAt]));

  useEffect(() => {
    let timer: number | undefined;
    const tick = () => {
      window.clearTimeout(timer);
      const now = refresh();
      const next = nextBoundary(
        (JSON.parse(key) as [string | null, string | null][]).map(([startsAt, endsAt]) => ({
          startsAt,
          endsAt,
        })),
        now,
      );
      if (next !== null) timer = window.setTimeout(tick, Math.min(next - now, MAX_DELAY));
    };
    tick();
    document.addEventListener("visibilitychange", tick);
    window.addEventListener("focus", tick);
    window.addEventListener("pageshow", tick);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", tick);
      window.removeEventListener("focus", tick);
      window.removeEventListener("pageshow", tick);
    };
  }, [key, refresh]);

  return { ...state, refresh };
}
