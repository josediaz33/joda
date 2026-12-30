"use client";
// Lista de sugerencias del buscador (WP-S13): patrón combobox de ARIA. El foco no sale del campo;
// la opción activa se marca con `aria-selected` y `aria-activedescendant`.
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { formatPyg } from "@joda/ui/format/money";
import { CONSULT_PRICE_LABEL, startingVariant } from "@/lib/catalog/queries";
import type { Product } from "@/lib/catalog/types";
import { OfferBefore } from "./offer-price";

/** `product` ya viene con la oferta vigente aplicada. */
export type SearchOption = { href: string } & ({ product: Product } | { label: string });
export type SearchGroup = { label: string; options: SearchOption[] };

function ProductRow({ product }: { product: Product }) {
  const priced = product.kind === "perfume" ? startingVariant(product) : product;
  return (
    <>
      <span
        className="search-thumb"
        style={{ backgroundColor: product.image?.background }}
        aria-hidden="true"
      >
        {product.image ? (
          <img src={product.image.src} alt="" width={48} height={48} decoding="async" />
        ) : (
          "JODA"
        )}
      </span>
      <span className="search-name">
        <small>{product.brand}</small>
        <strong>{product.name}</strong>
      </span>
      <span className="search-price">
        <OfferBefore offer={priced.offer} />
        {priced.pricePyg === null ? (
          <strong>{CONSULT_PRICE_LABEL}</strong>
        ) : (
          <>
            {product.kind === "perfume" && <small>Desde </small>}
            <strong>{formatPyg(priced.pricePyg)}</strong>
          </>
        )}
      </span>
    </>
  );
}

export function SearchResults({
  listId,
  groups,
  active,
  replace,
  onChoose,
}: {
  listId: string;
  groups: SearchGroup[];
  /** Posición de la opción activa contando todos los grupos; -1 ninguna. */
  active: number;
  /** El destino reemplaza la entrada de historial del buscador a pantalla completa. */
  replace: boolean;
  onChoose: (event: React.MouseEvent<HTMLAnchorElement>) => void;
}) {
  let position = 0;
  return (
    <div id={listId} role="listbox" aria-label="Sugerencias">
      {groups.map((group) => (
        <div key={group.label} role="group" aria-label={group.label}>
          <span className="search-group" aria-hidden="true">
            {group.label}
          </span>
          {group.options.map((option) => {
            const index = position++;
            return (
              <Link
                key={option.href}
                id={`${listId}-${index}`}
                href={option.href}
                prefetch={false}
                replace={replace}
                role="option"
                aria-selected={index === active}
                tabIndex={-1}
                className={"product" in option ? "search-option" : "search-option search-link"}
                onClick={onChoose}
              >
                {"product" in option ? (
                  <ProductRow product={option.product} />
                ) : (
                  <>
                    {option.label}
                    <ArrowRight size={16} aria-hidden="true" />
                  </>
                )}
              </Link>
            );
          })}
        </div>
      ))}
    </div>
  );
}
