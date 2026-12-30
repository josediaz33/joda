// Índice del buscador (WP-S13): se publica como archivo estático (`/buscador-index.json`) y el
// navegador lo pide recién al enfocar el buscador. Es el catálogo público con lo justo para pintar
// un resultado y aplicarle la oferta vigente: sin descripciones y con la foto chica.
import type { BestSellers, Product, ProductImage } from "@/lib/catalog/types";

export const SEARCH_INDEX_PATH = "/buscador-index.json";
const SUGGESTED = 5;

/** `suggested`: slugs que se ofrecen al enfocar, sin haber escrito nada. */
export type SearchIndex = { products: Product[]; suggested: string[] };

function thumbnail(image: ProductImage | null): ProductImage | null {
  if (!image) return null;
  const smallest = image.srcSet.trim().split(/\s+/)[0];
  return { ...image, src: smallest || image.src, srcSet: "" };
}

export function buildSearchIndex(
  products: readonly Product[],
  bestSellers: BestSellers,
): SearchIndex {
  const published = new Set(products.map((product) => product.slug));
  const { decants, watches, perfumes } = bestSellers;
  const ranked = [...decants.slice(0, 3), ...watches.slice(0, 1), ...perfumes, ...decants];
  const suggested = [...new Set(ranked)].filter((slug) => published.has(slug));
  return {
    products: products.map((product) => {
      // La foto del frasco solo no se usa en el buscador (WP-S19).
      const slim = { ...product, description: "", imageAlt: "", image: thumbnail(product.image) };
      if (slim.kind === "perfume") delete slim.bottleImage;
      return slim;
    }),
    suggested: (suggested.length ? suggested : products.map((product) => product.slug)).slice(
      0,
      SUGGESTED,
    ),
  };
}

const isText = (value: unknown): value is string => typeof value === "string";
const isAmount = (value: unknown) => isText(value) && /^\d+$/.test(value);

function isProduct(value: unknown): value is Product {
  if (!value || typeof value !== "object") return false;
  const product = value as Record<string, unknown>;
  if (![product.id, product.slug, product.name, product.brand].every(isText)) return false;
  if (product.kind === "watch") return isAmount(product.pricePyg);
  return (
    product.kind === "perfume" &&
    isText(product.family) &&
    Array.isArray(product.variants) &&
    product.variants.length > 0 &&
    product.variants.every(
      (variant) =>
        !!variant &&
        isText(variant.id) &&
        isText(variant.label) &&
        (variant.pricePyg === null || isAmount(variant.pricePyg)) &&
        typeof variant.volumeMl === "number",
    )
  );
}

/** Descarta lo que no tiene la forma esperada; `null` si la respuesta no es un índice. */
export function parseSearchIndex(raw: unknown): SearchIndex | null {
  if (!raw || typeof raw !== "object") return null;
  const { products, suggested } = raw as Record<string, unknown>;
  if (!Array.isArray(products) || !Array.isArray(suggested)) return null;
  return { products: products.filter(isProduct), suggested: suggested.filter(isText) };
}
