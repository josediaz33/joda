"use client";
import { useStore } from "./store-provider";

/** Avisos del carrito guardado; los comparten la bolsa y la pantalla del pedido. */
export function CartNotices() {
  const { removedCount, dismissRemoved, storageOk, catalogStatus, retryCatalog, unverified } =
    useStore();
  return (
    <>
      {removedCount > 0 && (
        <div className="notice" role="status">
          <p>
            {removedCount === 1
              ? "Quitamos de tu bolsa 1 producto que ya no está en el catálogo."
              : `Quitamos de tu bolsa ${removedCount} productos que ya no están en el catálogo.`}
          </p>
          <button type="button" className="text-link" onClick={dismissRemoved}>
            Entendido
          </button>
        </div>
      )}
      {catalogStatus === "error" && unverified > 0 && (
        <div className="notice notice-warning" role="alert">
          <p>No pudimos verificar los precios de tu bolsa guardada.</p>
          <button type="button" className="text-link" onClick={retryCatalog}>
            Reintentar
          </button>
        </div>
      )}
      {!storageOk && (
        <p className="notice notice-warning small" role="status">
          Tu navegador no deja guardar la bolsa: si recargás la página se vacía.
        </p>
      )}
    </>
  );
}
