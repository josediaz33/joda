"use client";
// Lista de sugerencias del buscador (WP-S13): patrón combobox de ARIA. El foco no sale del campo;
// la opción activa se marca con `aria-selected` y `aria-activedescendant`. Filas, coincidencia
// resaltada y siluetas según `Mj4` (WP-S28).
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { formatPyg } from "@joda/ui/format/money";
import { CONSULT_PRICE_LABEL, startingVariant } from "@/lib/catalog/queries";
import type { Product } from "@/lib/catalog/types";
import { highlight } from "@/lib/search/highlight";
import { OfferBefore } from "./offer-price";

/** `product` ya viene con la oferta vigente aplicada. `button`: la salida al catálogo, al pie. */
export type SearchOption = { href: string } & (
  { product: Product } | { label: string; button?: boolean }
);
/** `untitled`: el nombre del grupo queda solo para el lector de pantalla. */
export type SearchGroup = { label: string; untitled?: boolean; options: SearchOption[] };

function Highlighted({ text, query }: { text: string; query: string }) {
  return highlight(text, query).map((part, index) =>
    part.match ? <mark key={index}>{part.text}</mark> : part.text,
  );
}

/** La familia olfativa, sin la concentración («Eau de Parfum · Gourmand» → «gourmand»). */
function scentOf(product: Product): string {
  if (product.kind !== "perfume") return "";
  const last = product.family.split("·").at(-1)?.trim() ?? "";
  return /^(eau|extrait|parfum|perfume)\b/i.test(last) ? "" : last.toLowerCase();
}

function ProductRow({ product, query }: { product: Product; query: string }) {
  const priced = product.kind === "perfume" ? startingVariant(product) : product;
  const meta = [product.brand, scentOf(product)].filter(Boolean).join(", ");
  return (
    <>
      <span
        className="search-thumb"
        style={{ backgroundColor: product.image?.background }}
        aria-hidden="true"
      >
        {product.image ? (
          <img src={product.image.src} alt="" width={64} height={64} decoding="async" />
        ) : (
          "JODA"
        )}
      </span>
      {/* La marca va antes del nombre para el lector de pantalla; a la vista la ubica la grilla. */}
      <small className="search-meta">
        <Highlighted text={meta} query={query} />
      </small>{" "}
      <strong className="search-name">
        <Highlighted text={product.name} query={query} />
      </strong>
      <span className="search-price" data-offer={priced.offer ? "" : undefined}>
        <OfferBefore offer={priced.offer} />{" "}
        <span className="search-amount">
          {priced.pricePyg === null ? (
            <strong>{CONSULT_PRICE_LABEL}</strong>
          ) : (
            <>
              {product.kind === "perfume" && <small>Desde </small>}
              <strong>{formatPyg(priced.pricePyg)}</strong>
            </>
          )}
        </span>
      </span>
    </>
  );
}

function optionClass(option: SearchOption): string {
  if ("product" in option) return "search-option search-row";
  return option.button ? "search-option search-all" : "search-option search-link";
}

export function SearchResults({
  listId,
  groups,
  query,
  active,
  replace,
  onChoose,
}: {
  listId: string;
  groups: SearchGroup[];
  query: string;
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
          {!group.untitled && (
            <span className="search-group" aria-hidden="true">
              {group.label}
            </span>
          )}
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
                className={optionClass(option)}
                onClick={onChoose}
              >
                {"product" in option ? (
                  <ProductRow product={option.product} query={query} />
                ) : (
                  <>
                    {option.label}
                    {!option.button && <ArrowRight size={16} aria-hidden="true" />}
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

/** Siluetas con la forma de los resultados, mientras el índice tarda en llegar. */
export function SearchSkeleton({ titled }: { titled: boolean }) {
  return (
    <div className="search-skeleton" aria-hidden="true">
      {titled && (
        <span className="search-group">
          <i className="skeleton skeleton-label" />
        </span>
      )}
      {[0, 1, 2, 3].map((row) => (
        <div key={row} className="search-option search-row">
          <i className="skeleton search-thumb" />
          <i className="skeleton search-name" />
          <i className="skeleton search-meta" />
        </div>
      ))}
    </div>
  );
}
