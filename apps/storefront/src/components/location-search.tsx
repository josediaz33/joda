"use client";
import { useLayoutEffect, useSyncExternalStore } from "react";
import { useSearchParams } from "next/navigation";

// Filtros del catálogo en la URL SIN romper el HTML estático (WP-S05).
//
// `useSearchParams()` en una página exportada obliga a un `Suspense` y deja todo lo que cuelga de
// él como renderizado en el cliente: el HTML trae un respaldo y, al hidratar, se reemplaza entero
// (el catálogo se mandaba dos veces y las tarjetas «nuevas» retrasaban el LCP). Acá la query se lee
// como un almacén externo: el servidor (y la hidratación) ven la query vacía —la vista por defecto—
// y el HTML ya trae las tarjetas reales; recién después, si la URL tiene filtros, se actualiza.
// `LocationSearchSync` es lo único que queda bajo `Suspense`: no pinta nada, solo avisa cuándo el
// router de Next cambió la URL.

export const LOCATION_CHANGE = "joda:location-search";
/** Marca de la entrada de historial que abre el panel de filtros (`use-history-entry.ts`). */
export const SHEET_ENTRY = "jodaFilters";

function subscribe(onChange: () => void): () => void {
  window.addEventListener(LOCATION_CHANGE, onChange);
  window.addEventListener("popstate", onChange);
  return () => {
    window.removeEventListener(LOCATION_CHANGE, onChange);
    window.removeEventListener("popstate", onChange);
  };
}

/**
 * Cambia la URL (y por lo tanto la query que lee `useLocationSearch`) SIN navegar: `replaceState`
 * no pide nada al servidor. `router.replace` en un export estático dispara una petición RSC
 * (`catalogo.txt?…&_rsc=`) por cada filtro, que además falla según cómo el hosting sirva los `.txt`
 * (WP-S02b). Next integra `history.replaceState` con su router (`useSearchParams` se actualiza) y
 * atrás/adelante siguen funcionando por `popstate`.
 */
export function replaceLocationSearch(url: string): void {
  // La marca del panel abierto se conserva; el resto del estado lo repone Next.
  const state = window.history.state?.[SHEET_ENTRY] ? { [SHEET_ENTRY]: true } : null;
  window.history.replaceState(state, "", url);
  window.dispatchEvent(new Event(LOCATION_CHANGE));
}

/** `?categoria=perfumes&…` actual, o `""` en el servidor y durante la hidratación. */
export function useLocationSearch(): string {
  return useSyncExternalStore(
    subscribe,
    () => window.location.search,
    () => "",
  );
}

/** Avisa a `useLocationSearch` cuando el router de Next cambia la query (navegación del router o `history.replaceState`). */
export function LocationSearchSync() {
  const params = useSearchParams();
  useLayoutEffect(() => {
    window.dispatchEvent(new Event(LOCATION_CHANGE));
  }, [params]);
  return null;
}
