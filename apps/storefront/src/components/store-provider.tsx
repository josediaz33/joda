"use client";
import { createContext, useContext, useState, useRef, type ReactNode } from "react";
import { Dialog } from "radix-ui";
import { X, ShoppingBag, Minus, Plus, Trash2 } from "lucide-react";
import { formatPyg } from "@joda/ui/format/money";
export type BagItem = {
  id: string;
  name: string;
  label: string;
  pricePyg: string;
  quantity: number;
};
type Store = {
  items: BagItem[];
  add: (item: Omit<BagItem, "quantity">) => void;
  openBag: () => void;
  favorites: string[];
  toggleFavorite: (id: string) => void;
};
const StoreContext = createContext<Store | null>(null);
export function useStore() {
  const value = useContext(StoreContext);
  if (!value) throw new Error("Missing store provider");
  return value;
}
export function StoreProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<BagItem[]>([]);
  const [open, setOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const [favorites, setFavorites] = useState<string[]>([]);
  const returnFocus = useRef<HTMLElement | null>(null);
  const total = items.reduce(
    (sum, item) => sum + BigInt(item.pricePyg) * BigInt(item.quantity),
    0n,
  );
  function add(item: Omit<BagItem, "quantity">) {
    setItems((current) => {
      const existing = current.find((entry) => entry.id === item.id);
      return existing
        ? current.map((entry) =>
            entry.id === item.id ? { ...entry, quantity: Math.min(entry.quantity + 1, 9) } : entry,
          )
        : [...current, { ...item, quantity: 1 }];
    });
    setNotice(`${item.name}, ${item.label}, añadido a tu bolsa.`);
  }
  function change(id: string, amount: number) {
    setItems((current) =>
      current.map((item) =>
        item.id === id
          ? {
              ...item,
              quantity: Math.min(9, Math.max(1, item.quantity + amount)),
            }
          : item,
      ),
    );
  }
  return (
    <StoreContext.Provider
      value={{
        items,
        add,
        favorites,
        toggleFavorite: (id) =>
          setFavorites((current) =>
            current.includes(id) ? current.filter((value) => value !== id) : [...current, id],
          ),
        openBag: () => {
          returnFocus.current = document.activeElement as HTMLElement;
          setOpen(true);
        },
      }}
    >
      {children}
      <span className="sr-only" role="status">
        {notice}
      </span>
      <Dialog.Root open={open} onOpenChange={setOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="dialog-overlay" />
          <Dialog.Content
            className="bag-panel"
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              returnFocus.current?.focus();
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
            {!items.length ? (
              <div className="empty-bag">
                <ShoppingBag size={38} strokeWidth={1} />
                <h3>Tu próxima elección empieza acá.</h3>
                <p>Explorá la colección y probá los formatos.</p>
                <Dialog.Close className="button">Seguir explorando</Dialog.Close>
              </div>
            ) : (
              <>
                <ul className="bag-items">
                  {items.map((item) => (
                    <li key={item.id}>
                      <div className="bag-line-heading">
                        <div>
                          <h3>{item.name}</h3>
                          <p className="small muted">{item.label}</p>
                        </div>
                        <button
                          className="icon-button"
                          aria-label={`Eliminar ${item.name} ${item.label}`}
                          onClick={() =>
                            setItems((current) => current.filter((entry) => entry.id !== item.id))
                          }
                        >
                          <Trash2 size={18} />
                        </button>
                      </div>
                      <div className="bag-line-bottom">
                        <div className="quantity">
                          <button
                            aria-label={`Reducir cantidad de ${item.label}`}
                            disabled={item.quantity === 1}
                            onClick={() => change(item.id, -1)}
                          >
                            <Minus size={16} />
                          </button>
                          <span>{item.quantity}</span>
                          <button
                            aria-label={`Aumentar cantidad de ${item.label}`}
                            disabled={item.quantity === 9}
                            onClick={() => change(item.id, 1)}
                          >
                            <Plus size={16} />
                          </button>
                        </div>
                        <span>
                          {formatPyg((BigInt(item.pricePyg) * BigInt(item.quantity)).toString())}
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>
                <div className="bag-summary">
                  <div>
                    <span>Subtotal</span>
                    <strong>{formatPyg(total.toString())}</strong>
                  </div>
                  {/* WP-S03 reemplaza este botón por «Finalizar pedido». */}
                  <button className="button" disabled>
                    Finalizar pedido
                  </button>
                  <Dialog.Close className="text-link">Continuar explorando</Dialog.Close>
                </div>
              </>
            )}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </StoreContext.Provider>
  );
}
