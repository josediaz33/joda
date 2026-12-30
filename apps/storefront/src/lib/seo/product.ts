// SEO de la ficha de producto (WP-S05): descripción, imagen Open Graph y JSON-LD `Product`.
// Puro y sin acceso a la red: recibe el producto público (`lib/catalog/types.ts`) y arma solo lo que
// ya es público. Nunca costos, proveedores ni cantidades de stock (ADR-027).
import { isPending } from "@/config/business";
import type { Availability, Perfume, Product, Variant, Watch } from "@/lib/catalog/types";
import { formatPyg } from "@joda/ui/format/money";
import { productPath, startingPrice } from "@/lib/catalog/queries";
import { absoluteUrl } from "./site";

/** Imagen de marca para las páginas sin foto de producto (existe en `public/assets`). */
export const BRAND_IMAGE = { path: "/assets/joda-logo.png", width: 256, height: 256 };

const DESCRIPTION_LIMIT = 160;

/** Un marcador de negocio pendiente jamás sale en metadata, JSON-LD ni sitemap. */
export function publicText(text: string): string {
  if (isPending(text)) {
    throw new Error(`Un texto con marcador de negocio pendiente llegó al SEO: «${text}».`);
  }
  return text;
}

function clip(text: string): string {
  if (text.length <= DESCRIPTION_LIMIT) return text;
  const cut = text.slice(0, DESCRIPTION_LIMIT - 1);
  return `${cut.slice(0, cut.lastIndexOf(" ")).replace(/[,.;:]+$/, "")}…`;
}

function formatsPhrase(product: Perfume): string {
  const has = (format: Variant["format"]) => product.variants.some((v) => v.format === format);
  const parts = [
    has("decant") && "decants",
    has("sealed") && "frasco sellado",
    has("tester") && "tester",
  ]
    .filter(Boolean)
    .join(", ");
  return `Formatos: ${parts}.`;
}

/** Descripción factual: lo que dice el producto y su precio «desde»; nada que no esté en la ficha. */
export function productDescription(product: Product): string {
  const lead = `${product.name} de ${product.brand}`;
  const detail =
    product.description ||
    (product.kind === "perfume" && product.family ? `${product.family}.` : "");
  const starting = startingPrice(product);
  const price =
    starting === null ? "Consultá el precio por WhatsApp." : `Desde ${formatPyg(starting)}.`;
  const formats = product.kind === "perfume" ? ` ${formatsPhrase(product)}` : "";
  return publicText(clip(`${lead}. ${detail ? `${detail} ` : ""}${price}${formats}`));
}

export type OgImage = { url: string; width: number; height: number; alt: string };

/** Mayor variante de la foto (la de `srcSet` con más ancho): la que mejor sirve para compartir. */
function largestVariant(product: Product): { src: string; width: number; height: number } | null {
  const image = product.image;
  if (!image) return null;
  const candidates = image.srcSet
    .split(",")
    .map((entry) => entry.trim().split(/\s+/))
    .map(([src, descriptor]) => ({ src: src ?? "", width: Number.parseInt(descriptor ?? "", 10) }))
    .filter((candidate) => candidate.src && Number.isFinite(candidate.width));
  const best = candidates.sort((a, b) => b.width - a.width)[0];
  if (!best) return { src: image.src, width: image.width, height: image.height };
  return {
    src: best.src,
    width: best.width,
    height: Math.round((best.width * image.height) / image.width),
  };
}

/** Foto real del producto o, sin foto, la imagen de marca. URL absoluta. */
export function ogImage(product: Product): OgImage {
  const photo = largestVariant(product);
  if (photo) {
    return {
      url: absoluteUrl(photo.src),
      width: photo.width,
      height: photo.height,
      alt: publicText(product.imageAlt),
    };
  }
  return {
    url: absoluteUrl(BRAND_IMAGE.path),
    width: BRAND_IMAGE.width,
    height: BRAND_IMAGE.height,
    alt: "JODA Parfums",
  };
}

const AVAILABILITY_SCHEMA: Record<Exclude<Availability, "consult">, string> = {
  available: "https://schema.org/InStock",
  low: "https://schema.org/LimitedAvailability",
};

type Offer = {
  "@type": "Offer";
  url: string;
  sku?: string;
  name?: string;
  price: string;
  priceCurrency: "PYG";
  availability?: string;
};

/**
 * `consult` (sin existencia registrada, la UI dice «Consultar disponibilidad») no se traduce a
 * `OutOfStock` ni a `PreOrder`: ninguna es verdad. La oferta sale con su precio y sin
 * `availability`, que schema.org permite. Decisión provisional registrada en `docs/decisiones/WP-S05.md`.
 */
function offer(
  url: string,
  price: string,
  availability: Availability,
  extra: { sku?: string; name?: string } = {},
): Offer {
  return {
    "@type": "Offer",
    url,
    ...extra,
    price,
    priceCurrency: "PYG",
    ...(availability === "consult" ? {} : { availability: AVAILABILITY_SCHEMA[availability] }),
  };
}

function perfumeOffers(product: Perfume, url: string): Offer[] {
  // Sin precio no hay `Offer`: un decant «Consultar precio» no lleva precio en el JSON-LD.
  return product.variants.flatMap((variant: Variant) =>
    variant.pricePyg === null
      ? []
      : [
          offer(url, variant.pricePyg, variant.availability, {
            sku: variant.id,
            name: variant.label,
          }),
        ],
  );
}

function watchOffer(product: Watch, url: string): Offer {
  return offer(url, product.pricePyg, product.availability, { sku: product.id });
}

/** Objeto JSON-LD `Product` de la ficha. */
export function productJsonLd(product: Product): Record<string, unknown> {
  const url = absoluteUrl(productPath(product));
  const image = ogImage(product);
  const description = productDescription(product);
  const offers =
    product.kind === "perfume" ? perfumeOffers(product, url) : [watchOffer(product, url)];
  return {
    "@context": "https://schema.org",
    "@type": "Product",
    name: publicText(product.name),
    description,
    sku: product.id,
    url,
    brand: { "@type": "Brand", name: publicText(product.brand) },
    image: [image.url],
    ...(offers.length === 0 ? {} : { offers: product.kind === "perfume" ? offers : offers[0] }),
  };
}

/** Serializa JSON-LD para un `<script>`: `<` escapado para que ningún texto cierre la etiqueta. */
export function serializeJsonLd(value: unknown): string {
  return JSON.stringify(value).replace(/</g, "\\u003c");
}
