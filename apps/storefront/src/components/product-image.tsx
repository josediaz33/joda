import type { Product } from "@/lib/catalog/types";

/**
 * Foto del producto o, sin foto real, un placeholder neutro (nunca una foto
 * conceptual). El `<img>` lleva width/height reales: el contenedor reserva el
 * espacio y la foto se muestra entera (`object-fit: contain`), también las que
 * no son cuadradas. Sin servidor no hay optimizador de Next (ADR-027): las
 * variantes webp ya las generó el script del catálogo y `srcSet` + `sizes`
 * dejan elegir al navegador.
 */
export function ProductImage({
  product,
  sizes,
  eager = false,
}: {
  product: Product;
  sizes: string;
  /** Solo la foto principal de una ficha: es lo que más pesa en el LCP. */
  eager?: boolean;
}) {
  if (!product.image)
    return (
      <div className="product-placeholder" role="img" aria-label={`${product.name}, sin foto`}>
        <span aria-hidden="true">JODA</span>
      </div>
    );
  return (
    <img
      src={product.image.src}
      srcSet={product.image.srcSet}
      sizes={sizes}
      alt={product.imageAlt}
      width={product.image.width}
      height={product.image.height}
      loading={eager ? "eager" : "lazy"}
      fetchPriority={eager ? "high" : undefined}
      decoding="async"
    />
  );
}
