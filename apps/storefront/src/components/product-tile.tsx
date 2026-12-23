import Link from "next/link";
import type { Product } from "@/lib/catalog/types";
import { formatPyg } from "@joda/ui/format/money";
import { productAvailability, productPath, startingPrice } from "@/lib/catalog/queries";
import { AvailabilityBadge } from "./availability";
import { ProductImage } from "./product-image";

/**
 * Tarjeta de solo lectura (componente de servidor): inicio, relacionados y el
 * catálogo antes de hidratar. Lleva a la ficha, donde se elige el formato.
 */
export function ProductTile({
  product,
  headingLevel = "h3",
}: {
  product: Product;
  headingLevel?: "h2" | "h3";
}) {
  const Heading = headingLevel;
  const href = productPath(product);
  const isPerfume = product.kind === "perfume";
  return (
    <article className="product-card">
      <div className="product-media">
        <Link href={href} prefetch={false} className="product-image-link" tabIndex={-1} aria-hidden>
          <ProductImage
            product={product}
            sizes="(max-width: 700px) 46vw, (max-width: 1000px) 30vw, 24vw"
          />
        </Link>
      </div>
      <div className="product-info">
        <p className="product-brand">{product.brand}</p>
        <Heading>
          <Link href={href} prefetch={false}>
            {product.name}
          </Link>
        </Heading>
        <p className="product-meta">{isPerfume ? product.family : "Reloj"}</p>
        <p className="card-price">
          <small>Desde</small>
          <strong>{formatPyg(startingPrice(product))}</strong>
        </p>
        <AvailabilityBadge state={productAvailability(product)} />
      </div>
    </article>
  );
}

export function ProductTileGrid({
  products,
  headingLevel,
}: {
  products: Product[];
  headingLevel?: "h2" | "h3";
}) {
  return (
    <div className="product-grid">
      {products.map((product) => (
        <ProductTile key={product.id} product={product} headingLevel={headingLevel} />
      ))}
    </div>
  );
}
