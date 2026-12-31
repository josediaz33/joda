"use client";
// Panel modal y «atrás» (WP-S29): mientras está abierto hay una entrada de historial de más, así que
// «atrás» lo cierra sin salir de la página. Lo elegido en el panel ya está en la URL: al volver a la
// entrada de abajo (con «atrás» o al cerrar) se le pone esa URL, sin mover la página.
import { useEffect, useRef } from "react";
import { LOCATION_CHANGE, SHEET_ENTRY, replaceLocationSearch } from "./location-search";

/** En la entrada de abajo: le pone la URL actual y devuelve la restauración del desplazamiento. */
function settle(path: string, url: string, restoration: ScrollRestoration) {
  // El router de Next ya leyó la URL vieja: con este cambio aplica la actual, que es la que queda.
  if (window.location.pathname === path) replaceLocationSearch(url);
  // Después del viaje: antes, el navegador todavía puede restaurar el desplazamiento.
  window.setTimeout(() => {
    window.history.scrollRestoration = restoration;
  });
}

export function useHistoryEntry(open: boolean, close: () => void) {
  const latest = useRef(close);
  useEffect(() => {
    latest.current = close;
  });

  // Recargada con el panel abierto, su entrada sigue ahí y el panel no: se deshace.
  useEffect(() => {
    // Se mira al montar: después, la marca ya puede ser la del panel recién abierto.
    if (!window.history.state?.[SHEET_ENTRY]) return;
    const timer = window.setTimeout(() => {
      const { pathname, href } = window.location;
      window.addEventListener("popstate", () => settle(pathname, href, "auto"), { once: true });
      window.history.back();
    });
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!open) return;
    const path = window.location.pathname;
    let url = window.location.href;
    // Solo en la entrada del panel: al volver, el router avisa también con la URL vieja.
    const remember = () => {
      if (window.history.state?.[SHEET_ENTRY]) url = window.location.href;
    };
    const restoration = window.history.scrollRestoration;
    window.history.scrollRestoration = "manual";
    window.history.pushState({ ...window.history.state, [SHEET_ENTRY]: true }, "");

    const keep = () => settle(path, url, restoration);
    let popped = false;
    const onBack = () => {
      popped = true;
      keep();
      latest.current();
    };
    window.addEventListener(LOCATION_CHANGE, remember);
    window.addEventListener("popstate", onBack);
    return () => {
      window.removeEventListener(LOCATION_CHANGE, remember);
      window.removeEventListener("popstate", onBack);
      // Solo se vuelve atrás si la entrada actual es la que puso el panel.
      if (popped || !window.history.state?.[SHEET_ENTRY]) return;
      window.addEventListener("popstate", keep, { once: true });
      window.history.back();
    };
  }, [open]);
}
