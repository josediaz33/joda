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

const CHANGE_EVENT = "joda:location-search";

function subscribe(onChange: () => void): () => void {
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener("popstate", onChange);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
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
  window.history.replaceState(null, "", url);
  window.dispatchEvent(new Event(CHANGE_EVENT));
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
    window.dispatchEvent(new Event(CHANGE_EVENT));
  }, [params]);
  return null;
}
