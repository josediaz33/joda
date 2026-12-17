import type { Product } from "@/lib/catalog/types";
import { productJsonLd, serializeJsonLd } from "@/lib/seo/product";

/** JSON-LD `Product` de la ficha (WP-S05): datos estructurados para buscadores, generados en el export. */
export function ProductJsonLd({ product }: { product: Product }) {
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: serializeJsonLd(productJsonLd(product)) }}
    />
  );
}
