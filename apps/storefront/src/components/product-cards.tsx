"use client";
import { useId, useState } from "react";
import Link from "next/link";
import { Heart, Check } from "lucide-react";
import type { Perfume, Variant, Watch } from "@/lib/catalog/types";
import { CONSULT_PRICE_LABEL, productPath } from "@/lib/catalog/queries";
import { catalogPrice } from "@/lib/campaign/offers";
import { formatPyg } from "@joda/ui/format/money";
import { CardAvailability } from "./availability";
import { CardPhoto } from "./card-photo";
import { celebrateAdd } from "./celebrate-add";
import { ConsultPriceLink } from "./consult-price";
import { OfferBefore, OfferSaving } from "./offer-price";
import { ProductBadge } from "./product-badge";
import { useStore } from "./store-provider";
import { PRICE_SWAP, useChangeMotion } from "./use-change-motion";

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
      <Heart size={20} fill={active ? "currentColor" : "none"} />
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
    <button
      className={`card-add ${added ? "added" : ""}`}
      onClick={(event) => {
        celebrateAdd(event.currentTarget);
        onAdd();
      }}
    >
      {added && <Check size={20} aria-hidden="true" />}
      {added ? "Agregado" : "Agregar"}
      <span className="sr-only"> {name} a la bolsa</span>
    </button>
  );
}

/** En el selector: el tamaño; el tester se distingue del sellado del mismo tamaño. */
function optionLabel(variant: Variant): string {
  // Sin tamaño (decant sin precio, set): el nombre del formato.
  if (variant.volumeMl === 0) return variant.label;
  return variant.format === "tester" ? `Tester ${variant.volumeMl} ml` : `${variant.volumeMl} ml`;
}

const FORMAT_WORD = { sealed: "sellado", tester: "tester", decant: "decant" } as const;

/** Con un solo formato, tamaño y formato como en DsOfertas: «100 ml, sellado». */
function sizeLabel(variant: Variant): string {
  if (variant.volumeMl === 0) return variant.label;
  return `${variant.volumeMl} ml, ${FORMAT_WORD[variant.format]}`;
}

type CardProps = {
  headingLevel?: "h2" | "h3";
  /** Primeras tarjetas del catálogo: su foto es el LCP y no puede cargarse en diferido (WP-S05). */
  eagerImage?: boolean;
  /** Puesto en «Los más vendidos». */
  rank?: number;
};

export function PerfumeCard({
  headingLevel = "h3",
  eagerImage = false,
  rank,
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
  // Solo al elegir formato. Al filtrar (o al aplicar el filtro de la URL al cargar) el formato mostrado
  // cambia solo, y fundir el precio lo deja un instante sin contraste.
  const price = useChangeMotion<HTMLDivElement>(selectedId ?? null, PRICE_SWAP);
  // `null` = «Consultar precio»: sin bolsa.
  const { pricePyg } = variant;
  return (
    <article className="product-card">
      <div className="product-media">
        <CardPhoto product={product} sizes={IMAGE_SIZES} eager={eagerImage} />
        <ProductBadge offer={variant.offer} pricePyg={pricePyg} rank={rank} />
        <Favorite id={product.id} name={product.name} />
      </div>
      <div className="product-info">
        <p className="product-brand">{product.brand}</p>
        <Heading>
          <Link href={href} prefetch={false}>
            {product.name}
          </Link>
        </Heading>
        {options.length > 1 ? (
          <fieldset className="card-formats card-sizes">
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
                <span>{optionLabel(option)}</span>
              </label>
            ))}
          </fieldset>
        ) : (
          <p className="card-size">
            <span>{sizeLabel(variant)}</span>
          </p>
        )}
        <div
          ref={price}
          className="card-price"
          aria-live="polite"
          data-offer-price={variant.offer ? "" : undefined}
        >
          <p className="card-amount">
            <strong>{pricePyg === null ? CONSULT_PRICE_LABEL : formatPyg(pricePyg)}</strong>
            <OfferBefore offer={variant.offer} />
          </p>
          {variant.pricePerMlPyg !== null && (
            <small>{formatPyg(variant.pricePerMlPyg)} por ml</small>
          )}
          {pricePyg !== null && <OfferSaving offer={variant.offer} pricePyg={pricePyg} />}
        </div>
        <CardAvailability state={variant.availability} />
        {pricePyg === null ? (
          <ConsultPriceLink name={product.name} brand={product.brand} className="card-add" />
        ) : (
          <AddButton
            added={addedId === variant.id}
            name={`${product.name}, ${variant.label}`}
            onAdd={() => {
              add({
                id: variant.id,
                name: product.name,
                label: variant.label,
                pricePyg: catalogPrice({ pricePyg, offer: variant.offer }),
                availability: variant.availability,
              });
              setAddedId(variant.id);
            }}
          />
        )}
      </div>
    </article>
  );
}

export function WatchCard({
  product,
  headingLevel = "h3",
  eagerImage = false,
  rank,
}: CardProps & { product: Watch }) {
  const Heading = headingLevel;
  const { add } = useStore();
  const [added, setAdded] = useState(false);
  const href = productPath(product);
  return (
    <article className="product-card">
      <div className="product-media">
        <CardPhoto product={product} sizes={IMAGE_SIZES} eager={eagerImage} />
        <ProductBadge offer={product.offer} pricePyg={product.pricePyg} rank={rank} />
        <Favorite id={product.id} name={product.name} />
      </div>
      <div className="product-info">
        <p className="product-brand">{product.brand}</p>
        <Heading>
          <Link href={href} prefetch={false}>
            {product.name}
          </Link>
        </Heading>
        <div className="card-price" data-offer-price={product.offer ? "" : undefined}>
          <p className="card-amount">
            <strong>{formatPyg(product.pricePyg)}</strong>
            <OfferBefore offer={product.offer} />
          </p>
          <OfferSaving offer={product.offer} pricePyg={product.pricePyg} />
        </div>
        <CardAvailability state={product.availability} />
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
