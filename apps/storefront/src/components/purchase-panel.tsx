"use client";
import { useRef, useState } from "react";
import { Check } from "lucide-react";
import type { Perfume, Watch } from "@/lib/catalog/types";
import { sortedVariants } from "@/lib/catalog/filters";
import { CONSULT_PRICE_LABEL, startingVariant } from "@/lib/catalog/queries";
import { catalogPrice, discountPercent, withOffer } from "@/lib/campaign/offers";
import { formatPyg } from "@joda/ui/format/money";
import { AvailabilityBadge, CardAvailability } from "./availability";
import { BuyBar } from "./buy-bar";
import { celebrateAdd } from "./celebrate-add";
import { ConsultPriceLink } from "./consult-price";
import { OfferBefore, OfferSaving } from "./offer-price";
import { useOffers } from "./offers-provider";
import { useStore } from "./store-provider";
import { PRICE_SWAP, useChangeMotion } from "./use-change-motion";
import { useSlidingMark } from "./use-sliding-mark";

const CONSULT_NOTE = "Te confirmamos la disponibilidad por WhatsApp antes de coordinar el pago.";
const NO_PRICE_NOTE = "Te pasamos el precio y la disponibilidad por WhatsApp.";

function BagButton({
  added,
  onAdd,
  compact = false,
}: {
  added: boolean;
  onAdd: () => void;
  /** En la barra fija: en celular se lee «Agregar». */
  compact?: boolean;
}) {
  return (
    <button
      type="button"
      className={`button purchase-add ${added ? "added" : ""}`}
      onClick={(event) => {
        celebrateAdd(event.currentTarget);
        onAdd();
      }}
    >
      {added ? (
        <>
          <Check size={20} aria-hidden="true" /> Agregado
        </>
      ) : compact ? (
        <span>
          Agregar<span className="buy-bar-long"> a la bolsa</span>
        </span>
      ) : (
        "Agregar a la bolsa"
      )}
    </button>
  );
}

function SeeBag() {
  const { openBag } = useStore();
  return (
    <button type="button" className="text-link see-bag" onClick={openBag}>
      Ver mi bolsa
    </button>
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
  const { list, mark } = useSlidingMark(selected.id);
  const action = useRef<HTMLDivElement>(null);
  const { whatsapp } = useStore();
  // `null` = «Consultar precio»: sin bolsa.
  const { pricePyg } = selected;
  const added = addedId === selected.id;
  const addSelected = () => {
    if (pricePyg === null) return;
    add({
      id: selected.id,
      name: product.name,
      label: selected.label,
      pricePyg: catalogPrice({ pricePyg, offer: selected.offer }),
      availability: selected.availability,
    });
    setAddedId(selected.id);
  };
  const consultLink = (
    <ConsultPriceLink
      name={product.name}
      brand={product.brand}
      className="button button-whatsapp purchase-add"
    />
  );
  return (
    <div className="variant-selector">
      <fieldset className="variant-field">
        <legend>Elegí tu formato</legend>
        <div
          className="variant-options"
          ref={list}
          data-count={variants.length}
          data-mark={mark ? "" : undefined}
        >
          {mark && <span className="variant-mark" style={mark} aria-hidden="true" />}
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
              <span className="variant-name">{variant.label}</span>
              <span
                className={`variant-amount ${variant.pricePyg === null ? "is-consult" : ""}`}
                data-offer-price={variant.offer ? "" : undefined}
              >
                {variant.pricePyg === null ? CONSULT_PRICE_LABEL : formatPyg(variant.pricePyg)}
              </span>
              <OfferBefore offer={variant.offer} />
              {variant.pricePerMlPyg !== null && (
                <span className="variant-per-ml" data-offer-price={variant.offer ? "" : undefined}>
                  {formatPyg(variant.pricePerMlPyg)} / ml
                </span>
              )}
              <CardAvailability state={variant.availability} />
              {variant.offer && variant.pricePyg !== null && (
                <span className="variant-tag" data-offer-price="">
                  <span className="sr-only">Descuento </span>-
                  {discountPercent(variant.offer.beforePyg, variant.pricePyg)}%
                </span>
              )}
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
      <div className="variant-state">
        <AvailabilityBadge state={selected.availability} />
      </div>
      <div ref={action} className="purchase-action">
        {pricePyg === null ? consultLink : <BagButton added={added} onAdd={addSelected} />}
      </div>
      {added && <SeeBag />}
      <p className="purchase-note small muted">
        {pricePyg === null
          ? NO_PRICE_NOTE
          : selected.availability === "consult"
            ? CONSULT_NOTE
            : "Tu pedido se confirma por WhatsApp. No se cobra nada en el sitio."}
      </p>
      {(pricePyg !== null || whatsapp) && (
        <BuyBar
          anchor={action}
          product={product}
          format={selected.label}
          price={
            pricePyg !== null && (
              <p className="buy-bar-price" data-offer-price={selected.offer ? "" : undefined}>
                <strong>{formatPyg(pricePyg)}</strong>
                <OfferBefore offer={selected.offer} />
              </p>
            )
          }
          action={
            pricePyg === null ? (
              consultLink
            ) : (
              <BagButton added={added} onAdd={addSelected} compact />
            )
          }
        />
      )}
    </div>
  );
}

/** Ficha de reloj: una sola unidad, con su estado. */
export function WatchPurchase({ product: listed }: { product: Watch }) {
  const { offers } = useOffers();
  const product = withOffer(listed, offers) as Watch;
  const [added, setAdded] = useState(false);
  const { add } = useStore();
  const action = useRef<HTMLDivElement>(null);
  const addWatch = () => {
    add({
      id: product.id,
      name: product.name,
      label: "Unidad",
      pricePyg: catalogPrice(product),
      availability: product.availability,
    });
    setAdded(true);
  };
  return (
    <div className="variant-selector">
      <div className="variant-price" data-offer-price={product.offer ? "" : undefined}>
        <OfferBefore offer={product.offer} />
        <strong>{formatPyg(product.pricePyg)}</strong>
        {product.offer && (
          <span className="variant-tag" data-offer-price="">
            <span className="sr-only">Descuento </span>-
            {discountPercent(product.offer.beforePyg, product.pricePyg)}%
          </span>
        )}
        <OfferSaving offer={product.offer} pricePyg={product.pricePyg} />
      </div>
      <div className="variant-state">
        <AvailabilityBadge state={product.availability} />
      </div>
      <div ref={action} className="purchase-action">
        <BagButton added={added} onAdd={addWatch} />
      </div>
      {added && <SeeBag />}
      <p className="purchase-note small muted">
        {product.availability === "consult"
          ? CONSULT_NOTE
          : "Tu pedido se confirma por WhatsApp. No se cobra nada en el sitio."}
      </p>
      <BuyBar
        anchor={action}
        product={product}
        format="Unidad"
        price={
          <p className="buy-bar-price" data-offer-price={product.offer ? "" : undefined}>
            <strong>{formatPyg(product.pricePyg)}</strong>
            <OfferBefore offer={product.offer} />
          </p>
        }
        action={<BagButton added={added} onAdd={addWatch} compact />}
      />
    </div>
  );
}
