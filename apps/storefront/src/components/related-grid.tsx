"use client";
// «También te puede interesar» de la ficha (WP-S25): la misma tarjeta que el catálogo, con la oferta
// vigente.
import { DEFAULT_FILTERS, filterCatalog } from "@/lib/catalog/filters";
import type { Product } from "@/lib/catalog/types";
import { useOfferedProducts } from "./offers-provider";
import { PerfumeCard, WatchCard } from "./product-cards";

export function RelatedGrid({ products }: { products: Product[] }) {
  const priced = useOfferedProducts(products);
  // De a un producto, para conservar el orden de relación (el catálogo reordena por su cuenta).
  const entries = priced.flatMap((product) => filterCatalog([product], DEFAULT_FILTERS));
  return (
    <div className="product-grid">
      {entries.map(({ product, options, initial }) =>
        product.kind === "perfume" ? (
          <PerfumeCard key={product.id} product={product} options={options} initial={initial} />
        ) : (
          <WatchCard key={product.id} product={product} />
        ),
      )}
    </div>
  );
}
