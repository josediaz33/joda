"use client";
import { Notice } from "./notice";
import { useStore } from "./store-provider";

/** Avisos del carrito guardado; los comparten la bolsa y la pantalla del pedido. */
export function CartNotices() {
  const { removedCount, dismissRemoved, storageOk, catalogStatus, retryCatalog, unverified } =
    useStore();
  return (
    <>
      {removedCount > 0 && (
        <Notice
          tone="info"
          title="Actualizamos tu bolsa"
          role="status"
          action={
            <button type="button" className="text-link" onClick={dismissRemoved}>
              Entendido
            </button>
          }
        >
          {removedCount === 1
            ? "Quitamos de tu bolsa 1 producto que ya no está en el catálogo."
            : `Quitamos de tu bolsa ${removedCount} productos que ya no están en el catálogo.`}
        </Notice>
      )}
      {catalogStatus === "error" && unverified > 0 && (
        <Notice
          tone="error"
          title="Precios sin verificar"
          role="alert"
          action={
            <button type="button" className="text-link" onClick={retryCatalog}>
              Reintentar
            </button>
          }
        >
          No pudimos verificar los precios de tu bolsa guardada.
        </Notice>
      )}
      {!storageOk && (
        <Notice tone="warning" title="Tu bolsa no se guarda" role="status">
          Tu navegador no deja guardar la bolsa: si recargás la página se vacía.
        </Notice>
      )}
    </>
  );
}
