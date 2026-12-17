"use client";
import { useRef } from "react";
import Link from "next/link";
import { Dialog } from "radix-ui";
import { X, ShoppingBag, Minus, Plus, Trash2 } from "lucide-react";
import { formatPyg } from "@joda/ui/format/money";
import { MAX_QUANTITY, lineTotal } from "@/lib/cart/cart";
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

/** Bolsa lateral: líneas, cantidades y el paso a «Finalizar pedido». */
export function BagPanel({
  open,
  onOpenChange,
  onCloseFocus,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCloseFocus: () => void;
}) {
  const { items, total, count, unverified, catalogStatus, changeQuantity, remove } = useStore();
  const checking = unverified > 0 && catalogStatus !== "error";
  const empty = count === 0;
  // Al ir a «Finalizar pedido» el foco lo toma la pantalla nueva, no el botón de la bolsa.
  const leaving = useRef(false);
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-overlay" />
        <Dialog.Content
          className="bag-panel"
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            if (leaving.current) leaving.current = false;
            else onCloseFocus();
          }}
        >
          <div className="panel-heading">
            <Dialog.Title>Tu bolsa</Dialog.Title>
            <Dialog.Close className="icon-button" aria-label="Cerrar bolsa">
              <X size={22} />
            </Dialog.Close>
          </div>
          <Dialog.Description className="muted small">
            Tu pedido se confirma por WhatsApp. No se cobra nada en el sitio.
          </Dialog.Description>
          <CartNotices />
          {empty ? (
            <div className="empty-bag">
              <ShoppingBag size={38} strokeWidth={1} />
              <h3>Tu próxima elección empieza acá.</h3>
              <p>Explorá la colección y probá los formatos.</p>
              <Dialog.Close className="button">Seguir explorando</Dialog.Close>
            </div>
          ) : (
            <>
              {checking && (
                <p className="muted small" role="status">
                  Verificando tu bolsa guardada…
                </p>
              )}
              <ul className="bag-items">
                {items.map((item) => (
                  <li key={item.id}>
                    <div className="bag-line-heading">
                      <div>
                        <h3>{item.name}</h3>
                        <p className="small muted">
                          {item.label}
                          {item.availability === "consult" && " · a confirmar"}
                        </p>
                      </div>
                      <button
                        type="button"
                        className="icon-button"
                        aria-label={`Eliminar ${item.name} ${item.label}`}
                        onClick={() => remove(item.id)}
                      >
                        <Trash2 size={18} />
                      </button>
                    </div>
                    <div className="bag-line-bottom">
                      <div className="quantity">
                        <button
                          type="button"
                          aria-label={`Reducir cantidad de ${item.name} ${item.label}`}
                          disabled={item.quantity === 1}
                          onClick={() => changeQuantity(item.id, -1)}
                        >
                          <Minus size={16} />
                        </button>
                        <span aria-label={`Cantidad: ${item.quantity}`}>{item.quantity}</span>
                        <button
                          type="button"
                          aria-label={`Aumentar cantidad de ${item.name} ${item.label}`}
                          disabled={item.quantity === MAX_QUANTITY}
                          onClick={() => changeQuantity(item.id, 1)}
                        >
                          <Plus size={16} />
                        </button>
                      </div>
                      <span>{formatPyg(lineTotal(item).toString())}</span>
                    </div>
                  </li>
                ))}
              </ul>
              <div className="bag-summary">
                <div>
                  <span>Subtotal</span>
                  <strong>{formatPyg(total.toString())}</strong>
                </div>
                <Dialog.Close asChild>
                  {unverified > 0 || items.length === 0 ? (
                    <button type="button" className="button" disabled>
                      Finalizar pedido
                    </button>
                  ) : (
                    <Link
                      prefetch={false}
                      className="button"
                      href="/pedido"
                      onClick={() => {
                        leaving.current = true;
                      }}
                    >
                      Finalizar pedido
                    </Link>
                  )}
                </Dialog.Close>
                <Dialog.Close className="text-link">Continuar explorando</Dialog.Close>
              </div>
            </>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
