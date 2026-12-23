"use client";
import { useId, useState } from "react";
import Link from "next/link";
import { Heart, Plus, Check } from "lucide-react";
import type { Perfume, Variant, Watch } from "@/lib/catalog/types";
import { productPath } from "@/lib/catalog/queries";
import { catalogPrice } from "@/lib/campaign/offers";
import { formatPyg } from "@joda/ui/format/money";
import { AvailabilityBadge } from "./availability";
import { OfferBefore, OfferSaving } from "./offer-price";
import { ProductImage } from "./product-image";
import { useStore } from "./store-provider";

const IMAGE_SIZES = "(max-width: 700px) 46vw, (max-width: 1000px) 30vw, 24vw";

function Favorite({ id, name }: { id: string; name: string }) {
  const { favorites, toggleFavorite } = useStore();
  const active = favorites.includes(id);
  return (
    <button
      className={`favorite-button ${active ? "is-favorite" : ""}`}
      aria-label={`${active ? "Quitar" : "Guardar"} ${name} en favoritos`}
      aria-pressed={active}
      onClick={() => toggleFavorite(id)}
    >
      <Heart size={19} fill={active ? "currentColor" : "none"} strokeWidth={1.6} />
    </button>
  );
}

function AddButton({
  added,
  name,
  onAdd,
}: {
  added: boolean;
  /** Para el lector de pantalla: «Agregar» solo no dice qué producto. */
  name: string;
  onAdd: () => void;
}) {
  return (
    <button className={`card-add ${added ? "added" : ""}`} onClick={onAdd}>
      {added ? <Check size={17} aria-hidden="true" /> : <Plus size={17} aria-hidden="true" />}
      {added ? "Agregado" : "Agregar"}
      <span className="sr-only"> {name} a la bolsa</span>
    </button>
  );
}

/** Texto corto del chip: el tamaño; el tester se distingue del sellado del mismo tamaño. */
function chipLabel(variant: Variant): string {
  return variant.format === "tester" ? `Tester ${variant.volumeMl} ml` : `${variant.volumeMl} ml`;
}

type CardProps = {
  headingLevel?: "h2" | "h3";
  /** Primeras tarjetas del catálogo: su foto es el LCP y no puede cargarse en diferido (WP-S05). */
  eagerImage?: boolean;
};

export function PerfumeCard({
  headingLevel = "h3",
  eagerImage = false,
  product,
  options,
  initial,
}: CardProps & {
  product: Perfume;
  options: Variant[];
  initial: Variant | null;
}) {
  const Heading = headingLevel;
  const [selectedId, setSelectedId] = useState(initial?.id);
  const [addedId, setAddedId] = useState<string | null>(null);
  const { add } = useStore();
  // El mismo producto puede estar en dos filas del inicio: cada tarjeta, su grupo de radios.
  const group = useId();
  // Si un filtro nuevo quita el formato elegido, vuelve al preseleccionado.
  const variant =
    options.find((option) => option.id === selectedId) ??
    initial ??
    options[0] ??
    product.variants[0];
  const href = productPath(product);
  return (
    <article className="product-card">
      <div className="product-media">
        <Link href={href} prefetch={false} className="product-image-link" tabIndex={-1} aria-hidden>
          <ProductImage product={product} sizes={IMAGE_SIZES} eager={eagerImage} />
        </Link>
        <Favorite id={product.id} name={product.name} />
      </div>
      <div className="product-info">
        <p className="product-brand">{product.brand}</p>
        <Heading>
          <Link href={href} prefetch={false}>
            {product.name}
          </Link>
        </Heading>
        <p className="product-meta">{product.family}</p>
        <fieldset className="card-formats">
          <legend className="sr-only">Formato de {product.name}</legend>
          {options.map((option) => (
            <label
              key={option.id}
              className={`card-format ${variant.id === option.id ? "selected" : ""}`}
            >
              <input
                type="radio"
                name={`card-${group}-${product.id}`}
                checked={variant.id === option.id}
                onChange={() => setSelectedId(option.id)}
              />
              <span>{chipLabel(option)}</span>
            </label>
          ))}
        </fieldset>
        <div
          className="card-price"
          aria-live="polite"
          data-offer-price={variant.offer ? "" : undefined}
        >
          <OfferBefore offer={variant.offer} />
          <strong>{formatPyg(variant.pricePyg)}</strong>
          <small>
            {variant.label} · {formatPyg(variant.pricePerMlPyg)} / ml
          </small>
          <OfferSaving offer={variant.offer} pricePyg={variant.pricePyg} />
        </div>
        <AvailabilityBadge state={variant.availability} />
        <AddButton
          added={addedId === variant.id}
          name={`${product.name}, ${variant.label}`}
          onAdd={() => {
            add({
              id: variant.id,
              name: product.name,
              label: variant.label,
              pricePyg: catalogPrice(variant),
              availability: variant.availability,
            });
            setAddedId(variant.id);
          }}
        />
      </div>
    </article>
  );
}

export function WatchCard({
  product,
  headingLevel = "h3",
  eagerImage = false,
}: CardProps & { product: Watch }) {
  const Heading = headingLevel;
  const { add } = useStore();
  const [added, setAdded] = useState(false);
  const href = productPath(product);
  return (
    <article className="product-card">
      <div className="product-media">
        <Link href={href} prefetch={false} className="product-image-link" tabIndex={-1} aria-hidden>
          <ProductImage product={product} sizes={IMAGE_SIZES} eager={eagerImage} />
        </Link>
        <Favorite id={product.id} name={product.name} />
      </div>
      <div className="product-info">
        <p className="product-brand">{product.brand}</p>
        <Heading>
          <Link href={href} prefetch={false}>
            {product.name}
          </Link>
        </Heading>
        <p className="product-meta">Reloj</p>
        <div className="card-price" data-offer-price={product.offer ? "" : undefined}>
          <OfferBefore offer={product.offer} />
          <strong>{formatPyg(product.pricePyg)}</strong>
          <small>Por unidad</small>
          <OfferSaving offer={product.offer} pricePyg={product.pricePyg} />
        </div>
        <AvailabilityBadge state={product.availability} />
        <AddButton
          added={added}
          name={product.name}
          onAdd={() => {
            add({
              id: product.id,
              name: product.name,
              label: "Unidad",
              pricePyg: catalogPrice(product),
              availability: product.availability,
            });
            setAdded(true);
          }}
        />
      </div>
    </article>
  );
}
