"use client";
import { useState } from "react";
import Link from "next/link";
import { ArrowRight, Check, ChevronLeft, ChevronRight } from "lucide-react";
import { formatPyg } from "@joda/ui/format/money";
import { BEST_SELLERS } from "@/config/home";
import { defaultVariant, sortedVariants } from "@/lib/catalog/filters";
import { productPath } from "@/lib/catalog/queries";
import type { Availability, Perfume, Product, Variant, Watch } from "@/lib/catalog/types";
import { AvailabilityBadge } from "../availability";
import { ProductImage } from "../product-image";
import { useStore } from "../store-provider";
import { useRail } from "./use-rail";

export type BestSellerTab = (typeof BEST_SELLERS.tabs)[number] & { products: Product[] };

const IMAGE_SIZES = "(max-width: 700px) 52vw, 24vw";

/** Formatos que ofrece la tarjeta: los decants; sin decants, los frascos. */
function cardOptions(product: Perfume): Variant[] {
  const all = sortedVariants(product);
  const decants = all.filter((variant) => variant.format === "decant");
  return (decants.length ? decants : all).sort((a, b) => a.volumeMl - b.volumeMl);
}

/** 5 ml preseleccionado (como la maqueta) si está disponible. */
function startingOption(options: Variant[]): Variant | undefined {
  return (
    options.find((option) => option.volumeMl === 5 && option.availability !== "consult") ??
    defaultVariant(options)
  );
}

function Price({ price, detail, short }: { price: string; detail: string; short: string | null }) {
  return (
    <p className="home-price" aria-live="polite">
      <strong>{formatPyg(price)}</strong>
      {short && <span className="home-price-short">{short}</span>}
      <small>{detail}</small>
    </p>
  );
}

function AddButton({ added, name, onAdd }: { added: boolean; name: string; onAdd: () => void }) {
  return (
    <button type="button" className={`home-add ${added ? "added" : ""}`} onClick={onAdd}>
      {added && <Check size={16} aria-hidden="true" />}
      {added ? "Agregado" : "Agregar"}
      <span className="sr-only"> {name} a la bolsa</span>
    </button>
  );
}

function State({ availability }: { availability: Availability }) {
  return availability === "available" ? null : <AvailabilityBadge state={availability} />;
}

function Media({ product }: { product: Product }) {
  return (
    <Link
      href={productPath(product)}
      prefetch={false}
      className="home-card-media"
      tabIndex={-1}
      aria-hidden
    >
      <ProductImage product={product} sizes={IMAGE_SIZES} />
    </Link>
  );
}

function Heading({ product }: { product: Product }) {
  return (
    <>
      <p className="product-brand">{product.brand}</p>
      <h3>
        <Link href={productPath(product)} prefetch={false}>
          {product.name}
        </Link>
      </h3>
    </>
  );
}

function PerfumeBestSeller({ product }: { product: Perfume }) {
  const options = cardOptions(product);
  const [selectedId, setSelectedId] = useState(startingOption(options)?.id);
  const [addedId, setAddedId] = useState<string | null>(null);
  const { add } = useStore();
  const variant = options.find((option) => option.id === selectedId) ?? product.variants[0];
  return (
    <>
      <Media product={product} />
      <Heading product={product} />
      <fieldset className="home-formats">
        <legend className="sr-only">Formato de {product.name}</legend>
        {options.map((option) => (
          <label key={option.id} className={variant.id === option.id ? "selected" : ""}>
            <input
              type="radio"
              name={`top-${product.id}`}
              checked={variant.id === option.id}
              onChange={() => setSelectedId(option.id)}
            />
            <span>{option.volumeMl} ml</span>
          </label>
        ))}
      </fieldset>
      <div className="home-buy">
        <Price
          price={variant.pricePyg}
          short={`${variant.volumeMl} ml`}
          detail={`${formatPyg(variant.pricePerMlPyg)} por ml`}
        />
        <State availability={variant.availability} />
        <AddButton
          added={addedId === variant.id}
          name={`${product.name}, ${variant.label}`}
          onAdd={() => {
            add({
              id: variant.id,
              name: product.name,
              label: variant.label,
              pricePyg: variant.pricePyg,
              availability: variant.availability,
            });
            setAddedId(variant.id);
          }}
        />
      </div>
    </>
  );
}

/** Reloj con su botón: la usan «Los más vendidos» y la sección de relojes. */
export function WatchBestSeller({ product }: { product: Watch }) {
  const [added, setAdded] = useState(false);
  const { add } = useStore();
  return (
    <>
      <Media product={product} />
      <Heading product={product} />
      <div className="home-buy">
        <p className="home-price">
          <strong>{formatPyg(product.pricePyg)}</strong>
        </p>
        <State availability={product.availability} />
        <AddButton
          added={added}
          name={product.name}
          onAdd={() => {
            add({
              id: product.id,
              name: product.name,
              label: "Unidad",
              pricePyg: product.pricePyg,
              availability: product.availability,
            });
            setAdded(true);
          }}
        />
      </div>
    </>
  );
}

export function BestSellers({ tabs }: { tabs: BestSellerTab[] }) {
  const [activeId, setActiveId] = useState(tabs[0]?.id);
  const active = tabs.find((tab) => tab.id === activeId) ?? tabs[0];
  const rail = useRail<HTMLUListElement>(active?.id ?? "");
  if (!active) return null;
  return (
    <section className="home-section section best-sellers" aria-labelledby="best-sellers-title">
      <div className="best-heading">
        <h2 id="best-sellers-title">{BEST_SELLERS.title}</h2>
        <div className="best-tabs" role="group" aria-label="Categoría de los más vendidos">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              aria-pressed={tab.id === active.id}
              onClick={() => setActiveId(tab.id)}
            >
              {tab.label}
            </button>
          ))}
        </div>
        <Link prefetch={false} href={active.href} className="best-all">
          Ver todos <ArrowRight size={15} aria-hidden="true" />
        </Link>
        <div className="rail-arrows">
          <button
            type="button"
            aria-label="Productos anteriores"
            disabled={rail.atStart}
            onClick={() => rail.move(-1)}
          >
            <ChevronLeft size={18} aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-label="Más productos"
            disabled={rail.atEnd}
            onClick={() => rail.move(1)}
          >
            <ChevronRight size={18} aria-hidden="true" />
          </button>
        </div>
      </div>
      <ul className="home-rail" ref={rail.ref} onScroll={rail.onScroll}>
        {active.products.map((product, position) => (
          <li key={`${active.id}-${product.id}`} className="home-card">
            <span className="home-rank">
              <span className="sr-only">Puesto </span>#{position + 1}
            </span>
            {product.kind === "perfume" ? (
              <PerfumeBestSeller product={product} />
            ) : (
              <WatchBestSeller product={product} />
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
