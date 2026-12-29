// Lógica pura del carrito del storefront de temporada (WP-S03, ADR-027).
// Sin React ni almacenamiento: lo que se persiste son solo ids de formato y
// cantidades; nombre, formato y precio salen siempre del catálogo vigente.
import type { Availability } from "@/lib/catalog/types";

export const MAX_QUANTITY = 9;

/** Lo único que se guarda en el navegador: nunca datos personales ni tokens. */
export type CartLine = { id: string; quantity: number };

/** Una entrada del catálogo público que el carrito necesita para mostrarse. */
export type CartProduct = {
  id: string;
  name: string;
  label: string;
  /** Guaraníes enteros como string (nunca número). */
  pricePyg: string;
  availability: Availability;
  /** Combos (WP-S12): los perfumes que incluye. */
  detail?: string[];
  /** Miniatura para el resumen del pedido (WP-S21); ruta propia del sitio. */
  image?: string;
};

export type BagItem = CartProduct & { quantity: number };

const ID_PATTERN = /^[\w.-]{1,200}$/;

function clampQuantity(quantity: number): number {
  return Math.min(MAX_QUANTITY, Math.max(1, Math.trunc(quantity)));
}

/**
 * Lo leído del almacenamiento no es confiable (otra versión, edición a mano,
 * datos corruptos): se descarta lo que no tiene la forma esperada y se acotan
 * las cantidades. Un id repetido suma sus cantidades.
 */
export function sanitizeStoredLines(raw: unknown): CartLine[] {
  if (!Array.isArray(raw)) return [];
  const lines = new Map<string, number>();
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const { id, quantity } = entry as { id?: unknown; quantity?: unknown };
    if (typeof id !== "string" || !ID_PATTERN.test(id)) continue;
    if (typeof quantity !== "number" || !Number.isFinite(quantity) || quantity < 1) continue;
    lines.set(id, clampQuantity((lines.get(id) ?? 0) + quantity));
  }
  return [...lines].map(([id, quantity]) => ({ id, quantity }));
}

export function addLine(lines: CartLine[], id: string, amount = 1): CartLine[] {
  return lines.some((line) => line.id === id)
    ? lines.map((line) =>
        line.id === id ? { ...line, quantity: clampQuantity(line.quantity + amount) } : line,
      )
    : [...lines, { id, quantity: clampQuantity(amount) }];
}

export function changeQuantity(lines: CartLine[], id: string, amount: number): CartLine[] {
  return lines.map((line) =>
    line.id === id ? { ...line, quantity: clampQuantity(line.quantity + amount) } : line,
  );
}

export function removeLine(lines: CartLine[], id: string): CartLine[] {
  return lines.filter((line) => line.id !== id);
}

export type Reconciliation = {
  items: BagItem[];
  /** Líneas cuyo formato ya no está en el catálogo vigente. */
  removed: CartLine[];
};

/**
 * Cruza el carrito guardado con el catálogo vigente: los formatos que ya no
 * existen se descartan (el llamador avisa) y el resto toma nombre y precio de
 * hoy, no los que tenía cuando se agregó.
 */
export function reconcile(
  lines: CartLine[],
  catalog: ReadonlyMap<string, CartProduct>,
): Reconciliation {
  const items: BagItem[] = [];
  const removed: CartLine[] = [];
  for (const line of lines) {
    const product = catalog.get(line.id);
    if (product) items.push({ ...product, quantity: line.quantity });
    else removed.push(line);
  }
  return { items, removed };
}

/** Total en guaraníes: BigInt, porque un `number` pierde exactitud al acumular. */
export function cartTotal(items: readonly BagItem[]): bigint {
  return items.reduce((sum, item) => sum + BigInt(item.pricePyg) * BigInt(item.quantity), 0n);
}

export function lineTotal(item: BagItem): bigint {
  return BigInt(item.pricePyg) * BigInt(item.quantity);
}

export function itemCount(lines: readonly CartLine[]): number {
  return lines.reduce((sum, line) => sum + line.quantity, 0);
}
