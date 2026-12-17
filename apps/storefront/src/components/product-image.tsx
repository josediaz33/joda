import type { Product } from "@/lib/catalog/types";

/**
 * Foto del producto o, sin foto real, un placeholder neutro (nunca una foto
 * conceptual). El `<img>` lleva width/height reales: el contenedor reserva el
 * espacio y la foto se muestra entera (`object-fit: contain`), también las que
 * no son cuadradas. Sin servidor no hay optimizador de Next (ADR-027): las
 * variantes webp ya las generó el script del catálogo y `srcSet` + `sizes`
 * dejan elegir al navegador. Cuando la foto no llena el marco (no es cuadrada, o la ficha usa 5/4 en
 * móvil), el sobrante se pinta con el color de fondo de la propia foto (`image.background`, muestreado
 * por el script del catálogo), así que el marco se funda con ella en vez de dejar barras (WP-S02b).
 */
const HEX_COLOR = /^#[0-9a-f]{6}$/i;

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
      style={
        product.image.background && HEX_COLOR.test(product.image.background)
          ? { backgroundColor: product.image.background }
          : undefined
      }
    />
  );
}
