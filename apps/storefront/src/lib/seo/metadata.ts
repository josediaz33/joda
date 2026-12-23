// Metadata por página (WP-S05): título, descripción, URL canónica, Open Graph y Twitter. Cada página
// declara el suyo completo porque Next reemplaza (no mezcla) `openGraph` de la página sobre el del
// layout. Las URL relativas se resuelven contra `metadataBase` (`SITE_URL`, `lib/seo/site.ts`).
import type { Metadata } from "next";
import { findProduct, productPath } from "@/lib/catalog/queries";
import { getCatalogSource, type CatalogSource } from "@/lib/catalog/source";
import type { Product } from "@/lib/catalog/types";
import { BRAND_IMAGE, ogImage, productDescription, publicText, type OgImage } from "./product";

export const SITE_NAME = "JODA Parfums";
export const HOME_TITLE = "JODA Parfums — Perfumes, decants y relojes";
export const HOME_DESCRIPTION =
  "Perfumes, decants y relojes en Encarnación, Paraguay. Elegí tu formato y pedí por WhatsApp.";

/** Página con foto de producto o, por defecto, la imagen de marca. */
function imageFor(image: OgImage | undefined): OgImage {
  return (
    image ?? {
      url: BRAND_IMAGE.path,
      width: BRAND_IMAGE.width,
      height: BRAND_IMAGE.height,
      alt: SITE_NAME,
    }
  );
}

export function pageMetadata(options: {
  title: string;
  description: string;
  /** Ruta canónica (`/catalogo`). */
  path: string;
  image?: OgImage;
}): Metadata {
  const title = publicText(options.title);
  const description = publicText(options.description);
  const image = imageFor(options.image);
  return {
    title,
    description,
    alternates: { canonical: options.path },
    openGraph: {
      type: "website",
      siteName: SITE_NAME,
      locale: "es_PY",
      title,
      description,
      url: options.path,
      images: [{ url: image.url, width: image.width, height: image.height, alt: image.alt }],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [image.url],
    },
  };
}

/** Páginas que no se indexan (el pedido y su confirmación): sin canónica ni Open Graph. */
export function noIndexMetadata(title: string, description: string): Metadata {
  return {
    title: publicText(title),
    description: publicText(description),
    robots: { index: false, follow: false },
  };
}

/** Metadata de una ficha por `kind` y `slug`; un slug que no existe (la ruta de relleno del CI) no se indexa. */
export async function productMetadata(
  kind: Product["kind"],
  slug: string,
  source: CatalogSource = getCatalogSource(),
): Promise<Metadata> {
  const product = findProduct(await source.listProducts(), kind, slug);
  if (!product) return { robots: { index: false, follow: false } };
  return pageMetadata({
    title: `${product.name} de ${product.brand} | ${SITE_NAME}`,
    description: productDescription(product),
    path: productPath(product),
    image: ogImage(product),
  });
}
