// Índice público del catálogo para el carrito (WP-S03): lo justo para mostrar
// y reconciliar un carrito guardado (id, nombre, formato, precio y estado).
// Se publica como archivo estático (`/catalogo-index.json`) y el navegador lo
// pide solo cuando hay algo en el carrito, para no cargar todas las páginas.
// Misma lista blanca que el catálogo: sin costos, proveedores ni stock exacto.
import { comboCartProduct, type ResolvedCombo } from "@/lib/campaign/combos";
import type { Product } from "@/lib/catalog/types";
import type { CartProduct } from "./cart";

export const CATALOG_INDEX_PATH = "/catalogo-index.json";

/** Los precios son SIEMPRE los de catálogo: la oferta la aplica el navegador según la hora. */
export function buildCatalogIndex(
  products: readonly Product[],
  combos: readonly ResolvedCombo[] = [],
): CartProduct[] {
  const entries = products.flatMap((product): CartProduct[] =>
    product.kind === "perfume"
      ? product.variants.map((variant) => ({
          id: variant.id,
          name: product.name,
          label: variant.label,
          pricePyg: variant.pricePyg,
          availability: variant.availability,
        }))
      : [
          {
            id: product.id,
            name: product.name,
            label: "Unidad",
            pricePyg: product.pricePyg,
            availability: product.availability,
          },
        ],
  );
  const bundles = combos.flatMap((combo) =>
    combo.sizes.map((size) => comboCartProduct(combo, size)),
  );
  return [...entries, ...bundles];
}

/** Descarta lo que no tiene la forma esperada: una respuesta rara no rompe el carrito. */
export function parseCatalogIndex(raw: unknown): Map<string, CartProduct> {
  const index = new Map<string, CartProduct>();
  if (!Array.isArray(raw)) return index;
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const { id, name, label, pricePyg, availability, detail } = entry as Record<string, unknown>;
    if (
      typeof id === "string" &&
      typeof name === "string" &&
      typeof label === "string" &&
      typeof pricePyg === "string" &&
      /^\d+$/.test(pricePyg) &&
      (availability === "available" || availability === "low" || availability === "consult")
    ) {
      const parts = Array.isArray(detail) && detail.every((part) => typeof part === "string");
      index.set(id, {
        id,
        name,
        label,
        pricePyg,
        availability,
        ...(parts ? { detail: detail as string[] } : {}),
      });
    }
  }
  return index;
}
