// Índice público del catálogo para el carrito (WP-S03): lo justo para mostrar
// y reconciliar un carrito guardado (id, nombre, formato, precio y estado).
// Se publica como archivo estático (`/catalogo-index.json`) y el navegador lo
// pide solo cuando hay algo en el carrito, para no cargar todas las páginas.
// Misma lista blanca que el catálogo: sin costos, proveedores ni stock exacto.
import { comboCartProduct, type ResolvedCombo } from "@/lib/campaign/combos";
import type { Product, ProductImage } from "@/lib/catalog/types";
import type { CartProduct } from "./cart";

export const CATALOG_INDEX_PATH = "/catalogo-index.json";

/** La variante más chica de la foto (la primera del `srcSet`), para la miniatura del pedido. */
function thumbnail(image: ProductImage | null): { image?: string } {
  if (!image) return {};
  return { image: image.srcSet.split(/[\s,]+/)[0] || image.src };
}

/** Los precios son SIEMPRE los de catálogo: la oferta la aplica el navegador según la hora. */
export function buildCatalogIndex(
  products: readonly Product[],
  combos: readonly ResolvedCombo[] = [],
): CartProduct[] {
  const entries = products.flatMap((product): CartProduct[] =>
    product.kind === "perfume"
      ? // Sin precio no entra a la bolsa: ni siquiera figura en el índice.
        product.variants.flatMap(({ id, label, pricePyg, availability }) =>
          pricePyg === null
            ? []
            : [
                {
                  id,
                  name: product.name,
                  label,
                  pricePyg,
                  availability,
                  ...thumbnail(product.image),
                },
              ],
        )
      : [
          {
            id: product.id,
            name: product.name,
            label: "Unidad",
            pricePyg: product.pricePyg,
            availability: product.availability,
            ...thumbnail(product.image),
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
    const { id, name, label, pricePyg, availability, detail, image } = entry as Record<
      string,
      unknown
    >;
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
        // Solo rutas del propio sitio.
        ...(typeof image === "string" && /^\/(?!\/)/.test(image) ? { image } : {}),
      });
    }
  }
  return index;
}
