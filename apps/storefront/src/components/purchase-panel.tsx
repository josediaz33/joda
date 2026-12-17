"use client";
import { useState } from "react";
import { Check } from "lucide-react";
import type { Perfume, Watch } from "@/lib/catalog/types";
import { sortedVariants } from "@/lib/catalog/filters";
import { startingVariant } from "@/lib/catalog/queries";
import { formatPyg } from "@joda/ui/format/money";
import { AvailabilityBadge } from "./availability";
import { useStore } from "./store-provider";

const CONSULT_NOTE = "Te confirmamos la disponibilidad por WhatsApp antes de coordinar el pago.";

function BagButton({ added, onAdd }: { added: boolean; onAdd: () => void }) {
  const { openBag } = useStore();
  return (
    <>
      <button className="button purchase-add" onClick={onAdd}>
        {added ? (
          <>
            <Check size={18} aria-hidden="true" /> Agregado a tu bolsa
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
export function PerfumePurchase({ product }: { product: Perfume }) {
  const variants = sortedVariants(product);
  const [selectedId, setSelectedId] = useState(startingVariant(product).id);
  const [addedId, setAddedId] = useState<string | null>(null);
  const { add } = useStore();
  const selected =
    variants.find((variant) => variant.id === selectedId) ?? variants[0] ?? product.variants[0];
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
              <span className="variant-amount">{formatPyg(variant.pricePyg)}</span>
              <span className="variant-per-ml">{formatPyg(variant.pricePerMlPyg)} / ml</span>
              <AvailabilityBadge state={variant.availability} />
            </label>
          ))}
        </div>
      </fieldset>
      <div className="variant-price" aria-live="polite">
        <strong>{formatPyg(selected.pricePyg)}</strong>
        <span>
          {selected.label} · {formatPyg(selected.pricePerMlPyg)} por ml
        </span>
      </div>
      <BagButton
        added={addedId === selected.id}
        onAdd={() => {
          add({
            id: selected.id,
            name: product.name,
            label: selected.label,
            pricePyg: selected.pricePyg,
            availability: selected.availability,
          });
          setAddedId(selected.id);
        }}
      />
      <p className="purchase-note small muted">
        {selected.availability === "consult"
          ? CONSULT_NOTE
          : "Tu pedido se confirma por WhatsApp. No se cobra nada en el sitio."}
      </p>
    </div>
  );
}

/** Ficha de reloj: una sola unidad, con su estado. */
export function WatchPurchase({ product }: { product: Watch }) {
  const [added, setAdded] = useState(false);
  const { add } = useStore();
  return (
    <div className="variant-selector">
      <div className="variant-price">
        <strong>{formatPyg(product.pricePyg)}</strong>
        <AvailabilityBadge state={product.availability} />
      </div>
      <BagButton
        added={added}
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
      <p className="purchase-note small muted">
        {product.availability === "consult"
          ? CONSULT_NOTE
          : "Tu pedido se confirma por WhatsApp. No se cobra nada en el sitio."}
      </p>
    </div>
  );
}
