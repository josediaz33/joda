"use client";
// Filas de una sola línea con las tarjetas del catálogo (inicio, WP-S11): flechas en escritorio,
// deslizar en celular. Las tarjetas son las del catálogo.
import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowRight, ChevronLeft, ChevronRight } from "lucide-react";
import { DEFAULT_FILTERS, filterCatalog, type CategoryFilter } from "@/lib/catalog/filters";
import type { Product } from "@/lib/catalog/types";
import { useOfferedProducts } from "./offers-provider";
import { PerfumeCard, WatchCard } from "./product-cards";
import { useRail } from "./use-rail";

/** Encabezado con flechas y la lista deslizable; los hijos son los `<li>`. */
export function Rail({
  titleId,
  title,
  subtitle,
  href,
  linkLabel,
  controls,
  railKey,
  listId,
  children,
}: {
  titleId: string;
  /** Sin título visible, quedan solo las flechas (la sección ya lo dice). */
  title?: string;
  subtitle?: string;
  href?: string;
  linkLabel?: string;
  /** Selector que va junto al título (los más vendidos). */
  controls?: ReactNode;
  /** Cambia cuando cambia el contenido: la fila vuelve al principio. */
  railKey: string;
  listId?: string;
  children: ReactNode;
}) {
  const rail = useRail<HTMLUListElement>(railKey);
  // Sin nada al lado y con todo a la vista, la fila de flechas quedaría vacía.
  const heading = title || controls || href || !rail.atStart || !rail.atEnd;
  return (
    <>
      {heading && (
        <div className="section-heading section-heading-wrap">
          <div>
            {title && <h2 id={titleId}>{title}</h2>}
            {subtitle && <p>{subtitle}</p>}
          </div>
          <div className="row-actions">
            {controls}
            {href && (
              <Link prefetch={false} href={href} className="text-link">
                {linkLabel} <ArrowRight size={16} aria-hidden="true" />
              </Link>
            )}
            <div className="row-arrows">
              <button
                type="button"
                className="button button-outline button-icon"
                aria-label="Productos anteriores"
                disabled={rail.atStart}
                onClick={() => rail.move(-1)}
              >
                <ChevronLeft size={18} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="button button-outline button-icon"
                aria-label="Más productos"
                disabled={rail.atEnd}
                onClick={() => rail.move(1)}
              >
                <ChevronRight size={18} aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      )}
      <ul className="product-grid product-row" id={listId} ref={rail.ref} onScroll={rail.onScroll}>
        {children}
      </ul>
    </>
  );
}

export function ProductRow({
  titleId,
  title,
  subtitle,
  href,
  linkLabel,
  controls,
  products,
  category = "todos",
  ranked = false,
}: {
  titleId: string;
  title: string;
  subtitle?: string;
  href: string;
  linkLabel: string;
  controls?: ReactNode;
  products: Product[];
  /** Qué formatos ofrece cada tarjeta, como la pestaña del catálogo. */
  category?: CategoryFilter;
  /** Muestra el puesto sobre cada tarjeta. */
  ranked?: boolean;
}) {
  const priced = useOfferedProducts(products);
  // De a un producto, para conservar el orden de la fila (el catálogo reordena por su cuenta).
  const entries = priced.flatMap((product) =>
    filterCatalog([product], { ...DEFAULT_FILTERS, category }),
  );
  return (
    <Rail
      titleId={titleId}
      title={title}
      subtitle={subtitle}
      href={href}
      linkLabel={linkLabel}
      controls={controls}
      railKey={`${titleId}-${category}-${products[0]?.id ?? ""}`}
    >
      {entries.map(({ product, options, initial }, position) => (
        <li key={`${category}-${product.id}`} className="product-rank">
          {ranked && (
            <span className="product-rank-number">
              <span className="sr-only">Puesto </span>#{position + 1}
            </span>
          )}
          {product.kind === "perfume" ? (
            <PerfumeCard product={product} options={options} initial={initial} />
          ) : (
            <WatchCard product={product} />
          )}
        </li>
      ))}
    </Rail>
  );
}
