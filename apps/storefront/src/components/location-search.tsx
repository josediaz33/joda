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

/** `?categoria=perfumes&…` actual, o `""` en el servidor y durante la hidratación. */
export function useLocationSearch(): string {
  return useSyncExternalStore(
    subscribe,
    () => window.location.search,
    () => "",
  );
}

/** Avisa a `useLocationSearch` cuando el router de Next cambia la query (navegación o `router.replace`). */
export function LocationSearchSync() {
  const params = useSearchParams();
  useLayoutEffect(() => {
    window.dispatchEvent(new Event(CHANGE_EVENT));
  }, [params]);
  return null;
}
