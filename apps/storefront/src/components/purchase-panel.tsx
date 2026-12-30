"use client";
import { useState } from "react";
import { Check } from "lucide-react";
import type { Perfume, Watch } from "@/lib/catalog/types";
import { sortedVariants } from "@/lib/catalog/filters";
import { CONSULT_PRICE_LABEL, startingVariant } from "@/lib/catalog/queries";
import { catalogPrice, withOffer } from "@/lib/campaign/offers";
import { formatPyg } from "@joda/ui/format/money";
import { AvailabilityBadge } from "./availability";
import { ConsultPriceLink } from "./consult-price";
import { OfferBefore, OfferSaving } from "./offer-price";
import { useOffers } from "./offers-provider";
import { useStore } from "./store-provider";
import { PRICE_SWAP, useChangeMotion } from "./use-change-motion";

const CONSULT_NOTE = "Te confirmamos la disponibilidad por WhatsApp antes de coordinar el pago.";
const NO_PRICE_NOTE = "Te pasamos el precio y la disponibilidad por WhatsApp.";

function BagButton({ added, onAdd }: { added: boolean; onAdd: () => void }) {
  const { openBag } = useStore();
  return (
    <>
      <button className="button purchase-add" onClick={onAdd}>
        {added ? (
          <>
            <Check size={20} aria-hidden="true" /> Agregado a tu bolsa
          </>
        ) : (
          "Agregar a la bolsa"
        )}
      </button>
      {added && (
        <button className="text-link see-bag" onClick={openBag}>
          Ver mi bolsa
        </button>
      )}
    </>
  );
}

/** Ficha de perfume: formato (con precio por ml y estado de cada uno) y bolsa. */
export function PerfumePurchase({ product: listed }: { product: Perfume }) {
  const { offers } = useOffers();
  const product = withOffer(listed, offers) as Perfume;
  const variants = sortedVariants(product);
  // La preselección es la de siempre, con el precio de catálogo: la oferta no la cambia.
  const [selectedId, setSelectedId] = useState(startingVariant(listed).id);
  const [addedId, setAddedId] = useState<string | null>(null);
  const { add } = useStore();
  const selected =
    variants.find((variant) => variant.id === selectedId) ?? variants[0] ?? product.variants[0];
  const price = useChangeMotion<HTMLDivElement>(selected.id, PRICE_SWAP);
  // `null` = «Consultar precio»: sin bolsa.
  const { pricePyg } = selected;
  return (
    <div className="variant-selector">
      <fieldset>
        <legend>Elegí tu formato</legend>
        <div className="variant-options">
          {variants.map((variant) => (
            <label
              key={variant.id}
              className={`variant-option ${selected.id === variant.id ? "is-selected" : ""}`}
            >
              <input
                type="radio"
                name={`variant-${product.id}`}
                checked={selected.id === variant.id}
                onChange={() => setSelectedId(variant.id)}
              />
              <span className="variant-name">
                {variant.label}
                {selected.id === variant.id && <Check size={16} aria-hidden="true" />}
              </span>
              <span className="variant-amount" data-offer-price={variant.offer ? "" : undefined}>
                <OfferBefore offer={variant.offer} />{" "}
                {variant.pricePyg === null ? CONSULT_PRICE_LABEL : formatPyg(variant.pricePyg)}
              </span>
              {variant.pricePerMlPyg !== null && (
                <span className="variant-per-ml" data-offer-price={variant.offer ? "" : undefined}>
                  {formatPyg(variant.pricePerMlPyg)} / ml
                </span>
              )}
              <AvailabilityBadge state={variant.availability} />
            </label>
          ))}
        </div>
      </fieldset>
      <div
        ref={price}
        className="variant-price"
        aria-live="polite"
        data-offer-price={selected.offer ? "" : undefined}
      >
        <OfferBefore offer={selected.offer} />
        <strong>{pricePyg === null ? CONSULT_PRICE_LABEL : formatPyg(pricePyg)}</strong>
        <span>
          {selected.label}
          {selected.pricePerMlPyg !== null && ` · ${formatPyg(selected.pricePerMlPyg)} por ml`}
        </span>
        {pricePyg !== null && <OfferSaving offer={selected.offer} pricePyg={pricePyg} />}
      </div>
      {pricePyg === null ? (
        <ConsultPriceLink
          name={product.name}
          brand={product.brand}
          className="button button-whatsapp purchase-add"
        />
      ) : (
        <BagButton
          added={addedId === selected.id}
          onAdd={() => {
            add({
              id: selected.id,
              name: product.name,
              label: selected.label,
              pricePyg: catalogPrice({ pricePyg, offer: selected.offer }),
              availability: selected.availability,
            });
            setAddedId(selected.id);
          }}
        />
      )}
      <p className="purchase-note small muted">
        {pricePyg === null
          ? NO_PRICE_NOTE
          : selected.availability === "consult"
            ? CONSULT_NOTE
            : "Tu pedido se confirma por WhatsApp. No se cobra nada en el sitio."}
      </p>
    </div>
  );
}

/** Ficha de reloj: una sola unidad, con su estado. */
export function WatchPurchase({ product: listed }: { product: Watch }) {
  const { offers } = useOffers();
  const product = withOffer(listed, offers) as Watch;
  const [added, setAdded] = useState(false);
  const { add } = useStore();
  return (
    <div className="variant-selector">
      <div className="variant-price" data-offer-price={product.offer ? "" : undefined}>
        <OfferBefore offer={product.offer} />
        <strong>{formatPyg(product.pricePyg)}</strong>
        <OfferSaving offer={product.offer} pricePyg={product.pricePyg} />
        <AvailabilityBadge state={product.availability} />
      </div>
      <BagButton
        added={added}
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
      <p className="purchase-note small muted">
        {product.availability === "consult"
          ? CONSULT_NOTE
          : "Tu pedido se confirma por WhatsApp. No se cobra nada en el sitio."}
      </p>
    </div>
  );
}
