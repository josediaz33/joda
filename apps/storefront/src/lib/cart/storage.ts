// Persistencia del carrito en `localStorage` (WP-S03). El almacenamiento puede
// no existir o estar bloqueado (modo privado, cuota llena, política del
// navegador): todo acceso va en try/catch y un fallo nunca rompe la tienda;
// el carrito sigue funcionando en memoria.
import { sanitizeStoredLines, type CartLine } from "./cart";

export const CART_STORAGE_KEY = "joda.bag.v1";

export type KeyValueStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/** El `localStorage` del navegador, o `null` si acceder a él lanza. */
export function browserStorage(): KeyValueStorage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function readLines(storage: KeyValueStorage | null = browserStorage()): CartLine[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(CART_STORAGE_KEY);
    return raw ? sanitizeStoredLines(JSON.parse(raw)) : [];
  } catch {
    return [];
  }
}

/** `false` si no se pudo guardar: el carrito sigue en memoria y se le avisa a la clienta. */
export function writeLines(
  lines: readonly CartLine[],
  storage: KeyValueStorage | null = browserStorage(),
): boolean {
  if (!storage) return false;
  try {
    if (lines.length === 0) storage.removeItem(CART_STORAGE_KEY);
    else storage.setItem(CART_STORAGE_KEY, JSON.stringify(lines));
    return true;
  } catch {
    return false;
  }
}
