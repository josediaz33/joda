"use client";
// Fila de una sola línea con las tarjetas del catálogo (inicio, WP-S11): flechas en escritorio,
// deslizar en celular. Las tarjetas son las del catálogo, sin cambios.
import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowRight, ChevronLeft, ChevronRight } from "lucide-react";
import { DEFAULT_FILTERS, filterCatalog, type CategoryFilter } from "@/lib/catalog/filters";
import type { Product } from "@/lib/catalog/types";
import { PerfumeCard, WatchCard } from "./product-cards";
import { useRail } from "./use-rail";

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
  /** Selector que va junto al título (los más vendidos). */
  controls?: ReactNode;
  products: Product[];
  /** Qué formatos ofrece cada tarjeta, como la pestaña del catálogo. */
  category?: CategoryFilter;
  /** Muestra el puesto sobre cada tarjeta. */
  ranked?: boolean;
}) {
  const rail = useRail<HTMLUListElement>(`${titleId}-${category}-${products[0]?.id ?? ""}`);
  // De a un producto, para conservar el orden de la fila (el catálogo reordena por su cuenta).
  const entries = products.flatMap((product) =>
    filterCatalog([product], { ...DEFAULT_FILTERS, category }),
  );
  return (
    <>
      <div className="section-heading section-heading-wrap">
        <div>
          <h2 id={titleId}>{title}</h2>
          {subtitle && <p>{subtitle}</p>}
        </div>
        <div className="row-actions">
          {controls}
          <Link prefetch={false} href={href} className="text-link">
            {linkLabel} <ArrowRight size={16} aria-hidden="true" />
          </Link>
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
      <ul className="product-grid product-row" ref={rail.ref} onScroll={rail.onScroll}>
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
      </ul>
    </>
  );
}
