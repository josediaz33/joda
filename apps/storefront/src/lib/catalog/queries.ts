// Consultas de lectura sobre el catálogo (WP-S02). Puras: reciben los productos
// que entrega `CatalogSource`, de modo que la Fase 2 (ApiSource) no las toca.
import { defaultVariant, familyLabel, normalizeText, sortedVariants } from "./filters";
import type { Availability, Perfume, Product, Variant } from "./types";

/** Ruta de relleno cuando el catálogo está vacío: `output: "export"` exige al menos una. */
export const EMPTY_CATALOG_SLUG = "catalogo-vacio";

/** Ruta de la ficha: `/perfumes/<slug>` o `/relojes/<slug>` (ADR-027). */
export function productPath(product: Product): string {
  return `${product.kind === "perfume" ? "/perfumes" : "/relojes"}/${product.slug}`;
}

/** Nombre que comparten la foto de la tarjeta y la de la ficha al navegar (View Transitions). */
export function photoTransition(product: Product): string {
  return `foto-${product.kind}-${product.slug}`;
}

/** Texto público de cada estado: nunca la cantidad exacta. */
export const AVAILABILITY_LABEL: Record<Availability, string> = {
  available: "Disponible",
  low: "Últimas unidades",
  consult: "Consultar disponibilidad",
};

/** Lo que se dice en lugar del precio de un decant que no lo tiene (WP-S22). */
export const CONSULT_PRICE_LABEL = "Consultar precio";

/** Formato preseleccionado y precio «desde» de una ficha o tarjeta sin filtros. */
export function startingVariant(product: Perfume): Variant {
  return defaultVariant(sortedVariants(product)) ?? product.variants[0];
}

/** `null` = «Consultar precio»: la ficha no tiene ningún formato con precio. */
export function startingPrice(product: Product): string | null {
  return product.kind === "perfume" ? startingVariant(product).pricePyg : product.pricePyg;
}

/** Disponibilidad con la que se resume un producto: la mejor de sus formatos. */
export function productAvailability(product: Product): Availability {
  if (product.kind === "watch") return product.availability;
  const states = product.variants.map((variant) => variant.availability);
  return states.includes("available") ? "available" : states.includes("low") ? "low" : "consult";
}

export function findProduct(
  products: Product[],
  kind: Product["kind"],
  slug: string,
): Product | undefined {
  return products.find((product) => product.kind === kind && product.slug === slug);
}

/**
 * Productos para una portada o un «te puede interesar»: con foto y con algo
 * disponible primero, en el orden del catálogo (determinista entre builds).
 */
export function featuredProducts(
  products: Product[],
  kind: Product["kind"],
  limit: number,
  exclude?: Product,
): Product[] {
  return products
    .filter((product) => product.kind === kind && product !== exclude)
    .map((product, index) => ({ product, index }))
    .sort(
      (a, b) =>
        Number(Boolean(b.product.image)) - Number(Boolean(a.product.image)) ||
        Number(productAvailability(a.product) === "consult") -
          Number(productAvailability(b.product) === "consult") ||
        a.index - b.index,
    )
    .slice(0, limit)
    .map((item) => item.product);
}

/** Relacionados de una ficha: misma marca y misma familia olfativa primero. */
export function relatedProducts(products: Product[], product: Product, limit: number): Product[] {
  const brand = normalizeText(product.brand);
  const family = product.kind === "perfume" ? normalizeText(familyLabel(product) ?? "") : "";
  const score = (candidate: Product) =>
    (normalizeText(candidate.brand) === brand ? 2 : 0) +
    (family &&
    candidate.kind === "perfume" &&
    normalizeText(familyLabel(candidate) ?? "") === family
      ? 1
      : 0);
  return products
    .map((candidate, index) => ({ candidate, index }))
    .filter(
      ({ candidate }) =>
        candidate.kind === product.kind && candidate.id !== product.id && candidate.image,
    )
    .sort((a, b) => score(b.candidate) - score(a.candidate) || a.index - b.index)
    .slice(0, limit)
    .map((item) => item.candidate);
}
