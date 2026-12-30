// Ofertas de una campaña (WP-S12): lógica pura. Importes en guaraníes enteros como string, con
// BigInt para comparar y restar; nunca flotantes ni redondeo hacia arriba.
import type { OfferEntry, OfferTarget } from "../../config/campaign";
import type { CartProduct } from "../cart/cart";
import { pricePerMl } from "../catalog/price-per-ml";
import type { Product } from "../catalog/types";

export type ResolvedOffer = {
  key: string;
  /** Id con el que se agrega a la bolsa: el del formato, o el slug en relojes. */
  id: string;
  slug: string;
  beforePyg: string;
  offerPyg: string;
  /** Precio de catálogo cuando se construyó el sitio: a este vuelve al vencer. */
  catalogPyg: string;
  /** Guaraníes por ml al precio de oferta; `null` en relojes. */
  offerPricePerMlPyg: string | null;
};

export type SkipReason =
  | "no-cargado"
  | "no-publicado"
  | "sin-formato"
  | "concentracion"
  | "precio-no-menor"
  | "precio-invalido"
  | "repetida";

export type SkippedOffer = { offer: OfferEntry; reason: SkipReason; catalogPyg: string | null };

export type OfferResolution = {
  applied: ResolvedOffer[];
  skipped: SkippedOffer[];
  /** Formatos encontrados cuyo precio de catálogo no es el «antes» de la lista (se apliquen o no). */
  mismatches: { offer: OfferEntry; catalogPyg: string }[];
};

const AMOUNT = /^[1-9]\d*$/;

/** Formato exacto del catálogo al que apunta una oferta, o el motivo por el que no se encontró. */
function findTarget(
  products: readonly Product[],
  target: OfferTarget,
  beforePyg: string,
): { id: string; catalogPyg: string; volumeMl: number } | SkipReason {
  const product = products.find((candidate) => candidate.slug === target.slug);
  if (!product) return "no-publicado";
  if (product.kind === "watch") {
    return target.format === "watch"
      ? { id: product.slug, catalogPyg: product.pricePyg, volumeMl: 0 }
      : "sin-formato";
  }
  const sameFormat = product.variants.filter((candidate) => candidate.format === target.format);
  // 0 = la lista no dice el tamaño: vale el único de ese formato, lo traiga o no el v2; con varios,
  // el único que está al «antes» de la lista.
  const atList = sameFormat.filter((candidate) => candidate.pricePyg === beforePyg);
  const unsized = sameFormat.length === 1 ? sameFormat : atList;
  const variant =
    target.volumeMl === 0
      ? unsized.length === 1
        ? unsized[0]
        : undefined
      : sameFormat.find((candidate) => candidate.volumeMl === target.volumeMl);
  // Un decant «Consultar precio» no se oferta.
  if (!variant || variant.pricePyg === null) return "sin-formato";
  if (target.concentration && product.family.split("·")[0]?.trim() !== target.concentration) {
    return "concentracion";
  }
  return { id: variant.id, catalogPyg: variant.pricePyg, volumeMl: variant.volumeMl };
}

/**
 * Qué ofertas de la lista se pueden aplicar sobre el catálogo: coincidencia exacta de slug, formato,
 * tamaño y concentración, y solo si de verdad bajan el precio de catálogo.
 */
export function resolveOffers(
  products: readonly Product[],
  offers: readonly OfferEntry[],
): OfferResolution {
  const resolution: OfferResolution = { applied: [], skipped: [], mismatches: [] };
  const used = new Set<string>();
  for (const offer of offers) {
    const skip = (reason: SkipReason, catalogPyg: string | null = null) =>
      resolution.skipped.push({ offer, reason, catalogPyg });
    const { beforePyg, offerPyg, target } = offer;
    if (
      !AMOUNT.test(beforePyg) ||
      !AMOUNT.test(offerPyg) ||
      BigInt(offerPyg) >= BigInt(beforePyg)
    ) {
      skip("precio-invalido");
      continue;
    }
    if (!target) {
      skip("no-cargado");
      continue;
    }
    const found = findTarget(products, target, beforePyg);
    if (typeof found === "string") {
      skip(found);
      continue;
    }
    if (found.catalogPyg !== beforePyg) {
      resolution.mismatches.push({ offer, catalogPyg: found.catalogPyg });
    }
    if (BigInt(found.catalogPyg) <= BigInt(offerPyg)) {
      skip("precio-no-menor", found.catalogPyg);
      continue;
    }
    if (used.has(found.id)) {
      skip("repetida", found.catalogPyg);
      continue;
    }
    used.add(found.id);
    resolution.applied.push({
      key: offer.key,
      id: found.id,
      slug: target.slug,
      beforePyg,
      offerPyg,
      catalogPyg: found.catalogPyg,
      offerPricePerMlPyg:
        found.volumeMl > 0 ? String(pricePerMl(Number(offerPyg), found.volumeMl)) : null,
    });
  }
  return resolution;
}

/** Guaraníes que se ahorran sobre el «antes». */
export function savingPyg(beforePyg: string, pricePyg: string): string {
  return String(BigInt(beforePyg) - BigInt(pricePyg));
}

/** Porcentaje entero de descuento, siempre hacia abajo: nunca se anuncia más de lo que es. */
export function discountPercent(beforePyg: string, offerPyg: string): number {
  return Number(((BigInt(beforePyg) - BigInt(offerPyg)) * 100n) / BigInt(beforePyg));
}

/** La «X» de «Hasta X % OFF»; 0 sin ofertas. */
export function maxDiscountPercent(offers: Iterable<ResolvedOffer>): number {
  let max = 0;
  for (const offer of offers) {
    max = Math.max(max, discountPercent(offer.beforePyg, offer.offerPyg));
  }
  return max;
}

export type OfferMap = ReadonlyMap<string, ResolvedOffer>;

export const NO_OFFERS: OfferMap = new Map();

export function offerMap(offers: readonly ResolvedOffer[]): OfferMap {
  return new Map(offers.map((offer) => [offer.id, offer]));
}

/** La oferta que baja este precio, si la hay. Aplicarla dos veces no hace nada. */
function offerFor(
  offers: OfferMap,
  id: string,
  pricePyg: string | null,
): ResolvedOffer | undefined {
  const offer = offers.get(id);
  return offer && pricePyg !== null && BigInt(pricePyg) > BigInt(offer.offerPyg)
    ? offer
    : undefined;
}

/**
 * Pone el precio de oferta en el producto: es el ÚNICO lugar donde cambia, así inicio, catálogo,
 * buscador y ficha muestran, ordenan y filtran por el mismo número.
 */
export function withOffer(product: Product, offers: OfferMap): Product {
  if (offers.size === 0) return product;
  if (product.kind === "watch") {
    const offer = offerFor(offers, product.id, product.pricePyg);
    return offer
      ? {
          ...product,
          pricePyg: offer.offerPyg,
          offer: { beforePyg: offer.beforePyg, catalogPyg: product.pricePyg },
        }
      : product;
  }
  if (!product.variants.some((variant) => offerFor(offers, variant.id, variant.pricePyg))) {
    return product;
  }
  const [head, ...rest] = product.variants.map((variant) => {
    const offer = offerFor(offers, variant.id, variant.pricePyg);
    return offer && variant.pricePyg !== null
      ? {
          ...variant,
          pricePyg: offer.offerPyg,
          // Sin precio por ml en catálogo (set o sin tamaño), tampoco con la oferta.
          pricePerMlPyg:
            variant.pricePerMlPyg === null
              ? null
              : (offer.offerPricePerMlPyg ?? variant.pricePerMlPyg),
          offer: { beforePyg: offer.beforePyg, catalogPyg: variant.pricePyg },
        }
      : variant;
  });
  return { ...product, variants: [head!, ...rest] };
}

/** Precio de catálogo: es el que se guarda en la bolsa, para que la oferta nunca quede pegada. */
export function catalogPrice(priced: { pricePyg: string; offer?: { catalogPyg: string } }): string {
  return priced.offer?.catalogPyg ?? priced.pricePyg;
}

/** Línea de la bolsa al precio que corresponde con estas ofertas. */
export function priceItem<Item extends CartProduct>(item: Item, offers: OfferMap): Item {
  const offer = offerFor(offers, item.id, item.pricePyg);
  return offer ? { ...item, pricePyg: offer.offerPyg } : item;
}
