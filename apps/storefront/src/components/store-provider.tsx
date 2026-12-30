"use client";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import dynamic from "next/dynamic";
import {
  addLine,
  cartTotal,
  changeQuantity,
  itemCount,
  reconcile,
  removeLine,
  type BagItem,
  type CartLine,
  type CartProduct,
} from "@/lib/cart/cart";
import { CATALOG_INDEX_PATH, parseCatalogIndex } from "@/lib/cart/catalog-index";
import { browserStorage, readLines, writeLines } from "@/lib/cart/storage";
import { priceItem } from "@/lib/campaign/offers";
import { useOffers } from "./offers-provider";

export type { BagItem };

// La bolsa lateral (Radix Dialog) pesa ~16 kB comprimidos y no hace falta hasta que se abre: se carga
// en el primer `openBag`, no en cada página (presupuesto de rendimiento, WP-S05).
const BagPanel = dynamic(() => import("./bag-panel").then((module) => module.BagPanel), {
  ssr: false,
});

/** `loading`: se está verificando el carrito guardado contra el catálogo vigente. */
export type CatalogStatus = "idle" | "loading" | "ready" | "error";

type Store = {
  /** Número de WhatsApp de la tienda (solo dígitos) o `null` si no está cargado. */
  whatsapp: string | null;
  /** `false` hasta que se leyó el carrito guardado (el HTML estático no lo conoce). */
  hydrated: boolean;
  /** Líneas del carrito que ya se pudieron mostrar (con nombre, formato y precio vigentes). */
  items: BagItem[];
  /** Unidades en el carrito, incluidas las que todavía se están verificando. */
  count: number;
  total: bigint;
  /** Líneas guardadas que aún no se verificaron contra el catálogo. */
  unverified: number;
  catalogStatus: CatalogStatus;
  retryCatalog: () => void;
  /** `false` si el navegador no deja guardar: el carrito no sobrevive a una recarga. */
  storageOk: boolean;
  /** Cuántas líneas guardadas se descartaron por ya no estar en el catálogo (0 si no hay aviso). */
  removedCount: number;
  dismissRemoved: () => void;
  add: (product: CartProduct) => void;
  /** Cuántas veces se agregó en esta visita y desde qué botón fue la última (el aviso, WP-S27). */
  added: { count: number; trigger: HTMLElement | null };
  changeQuantity: (id: string, amount: number) => void;
  remove: (id: string) => void;
  clear: () => void;
  /** `returnTo`: a dónde vuelve el foco al cerrar; si no es un elemento, el que lo tiene ahora. */
  openBag: (returnTo?: unknown) => void;
  bagOpen: boolean;
  /**
   * Las líneas al precio de AHORA MISMO (WP-S12): relee la hora antes de armar el pedido, por si la
   * campaña venció con la pantalla abierta.
   */
  priceNow: () => BagItem[];
  /** Enlace de WhatsApp del último pedido armado; solo en memoria, nunca se guarda. */
  lastOrderUrl: string | null;
  /** `validUntil`: hasta cuándo valen sus precios (`null` si no lleva ofertas). */
  setLastOrderUrl: (url: string | null, validUntil?: number | null) => void;
  favorites: string[];
  toggleFavorite: (id: string) => void;
};

const StoreContext = createContext<Store | null>(null);
const NO_CATALOG: ReadonlyMap<string, CartProduct> = new Map();

export function useStore() {
  const value = useContext(StoreContext);
  if (!value) throw new Error("Missing store provider");
  return value;
}

/**
 * Devuelve el foco al botón con el que se abrió la bolsa, sin mover la página. Si ya no está, quedó
 * inerte (la barra fija escondida) o nunca tuvo el foco (Safari no lo da al hacer clic), va al botón
 * de la bolsa de la cabecera.
 */
function focusBack(target: HTMLElement | null) {
  const usable =
    target && target !== document.body && target.isConnected && !target.closest("[inert]");
  (usable ? target : document.querySelector<HTMLElement>("[data-bag-button]"))?.focus({
    preventScroll: true,
  });
}

export function StoreProvider({
  children,
  whatsapp = null,
}: {
  children: ReactNode;
  whatsapp?: string | null;
}) {
  const [lines, setLines] = useState<CartLine[]>([]);
  const [catalog, setCatalog] = useState<ReadonlyMap<string, CartProduct>>(NO_CATALOG);
  const [catalogStatus, setCatalogStatus] = useState<CatalogStatus>("idle");
  const [hydrated, setHydrated] = useState(false);
  const [storageOk, setStorageOk] = useState(true);
  const [removedCount, setRemovedCount] = useState(0);
  const [open, setOpen] = useState(false);
  const [bagMounted, setBagMounted] = useState(false);
  const [notice, setNotice] = useState("");
  const [added, setAdded] = useState<Store["added"]>({ count: 0, trigger: null });
  const [favorites, setFavorites] = useState<string[]>([]);
  const [lastOrder, setLastOrder] = useState<{ url: string; validUntil: number | null } | null>(
    null,
  );
  const campaign = useOffers();
  const returnFocus = useRef<HTMLElement | null>(null);
  const linesRef = useRef(lines);
  const requested = useRef(false);

  useEffect(() => {
    linesRef.current = lines;
  }, [lines]);

  // El carrito guardado se lee después de hidratar: el HTML estático no lo conoce.
  useEffect(() => {
    setLines(readLines());
    setStorageOk(browserStorage() !== null);
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (hydrated) setStorageOk(writeLines(lines));
  }, [lines, hydrated]);

  const loadCatalog = useCallback(async () => {
    setCatalogStatus("loading");
    try {
      const response = await fetch(CATALOG_INDEX_PATH);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const index = parseCatalogIndex(await response.json());
      const { removed } = reconcile(linesRef.current, index);
      setCatalog(index);
      if (removed.length) {
        setLines((current) => current.filter((line) => index.has(line.id)));
        setRemovedCount((count) => count + removed.length);
      }
      setCatalogStatus("ready");
    } catch {
      requested.current = false;
      setCatalogStatus("error");
    }
  }, []);

  // Solo se pide el catálogo si hay líneas guardadas que no se pudieron mostrar.
  const unverified = lines.filter((line) => !catalog.has(line.id)).length;
  useEffect(() => {
    if (hydrated && unverified > 0 && !requested.current && catalogStatus !== "error") {
      requested.current = true;
      void loadCatalog();
    }
  }, [hydrated, unverified, catalogStatus, loadCatalog]);

  // El catálogo de la bolsa guarda precios de catálogo; la oferta se aplica al mostrar.
  const listed = useMemo(() => reconcile(lines, catalog).items, [lines, catalog]);
  const items = useMemo(
    () => listed.map((item) => priceItem(item, campaign.offers)),
    [listed, campaign.offers],
  );

  const value: Store = {
    whatsapp,
    hydrated,
    items,
    count: itemCount(lines),
    total: cartTotal(items),
    unverified,
    catalogStatus,
    retryCatalog: () => {
      requested.current = true;
      void loadCatalog();
    },
    storageOk,
    removedCount,
    dismissRemoved: () => setRemovedCount(0),
    add: (product) => {
      setCatalog((current) => new Map(current).set(product.id, product));
      setLines((current) => addLine(current, product.id));
      setNotice(`${product.name}, ${product.label}, añadido a tu bolsa.`);
      const trigger = document.activeElement as HTMLElement | null;
      setAdded((current) => ({ count: current.count + 1, trigger }));
    },
    added,
    changeQuantity: (id, amount) => setLines((current) => changeQuantity(current, id, amount)),
    remove: (id) => setLines((current) => removeLine(current, id)),
    clear: () => {
      setLines([]);
      setNotice("Tu bolsa quedó vacía.");
    },
    bagOpen: open,
    openBag: (returnTo) => {
      returnFocus.current =
        returnTo instanceof HTMLElement ? returnTo : (document.activeElement as HTMLElement | null);
      setBagMounted(true);
      setOpen(true);
    },
    priceNow: () => {
      const offers = campaign.refresh();
      return listed.map((item) => priceItem(item, offers));
    },
    lastOrderUrl:
      lastOrder && (lastOrder.validUntil === null || campaign.now <= lastOrder.validUntil)
        ? lastOrder.url
        : null,
    setLastOrderUrl: (url, validUntil = null) => setLastOrder(url ? { url, validUntil } : null),
    favorites,
    toggleFavorite: (id) =>
      setFavorites((current) =>
        current.includes(id) ? current.filter((value) => value !== id) : [...current, id],
      ),
  };

  return (
    <StoreContext.Provider value={value}>
      {children}
      <span className="sr-only" role="status">
        {notice}
      </span>
      {bagMounted && (
        <BagPanel
          open={open}
          onOpenChange={setOpen}
          onCloseFocus={() => focusBack(returnFocus.current)}
        />
      )}
    </StoreContext.Provider>
  );
}
