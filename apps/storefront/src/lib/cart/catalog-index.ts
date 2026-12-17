// Índice público del catálogo para el carrito (WP-S03): lo justo para mostrar
// y reconciliar un carrito guardado (id, nombre, formato, precio y estado).
// Se publica como archivo estático (`/catalogo-index.json`) y el navegador lo
// pide solo cuando hay algo en el carrito, para no cargar todas las páginas.
// Misma lista blanca que el catálogo: sin costos, proveedores ni stock exacto.
import type { Product } from "@/lib/catalog/types";
import type { CartProduct } from "./cart";

export const CATALOG_INDEX_PATH = "/catalogo-index.json";

export function buildCatalogIndex(products: readonly Product[]): CartProduct[] {
  return products.flatMap((product): CartProduct[] =>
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
}

/** Descarta lo que no tiene la forma esperada: una respuesta rara no rompe el carrito. */
export function parseCatalogIndex(raw: unknown): Map<string, CartProduct> {
  const index = new Map<string, CartProduct>();
  if (!Array.isArray(raw)) return index;
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const { id, name, label, pricePyg, availability } = entry as Record<string, unknown>;
    if (
      typeof id === "string" &&
      typeof name === "string" &&
      typeof label === "string" &&
      typeof pricePyg === "string" &&
      /^\d+$/.test(pricePyg) &&
      (availability === "available" || availability === "low" || availability === "consult")
    ) {
      index.set(id, { id, name, label, pricePyg, availability });
    }
  }
  return index;
}
