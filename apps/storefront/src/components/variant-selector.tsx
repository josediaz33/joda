"use client";
import { useState } from "react";
import { Check } from "lucide-react";
import type { Perfume } from "@/lib/catalog/types";
import { formatPyg } from "@joda/ui/format/money";
import { useStore } from "./store-provider";
export function VariantSelector({
  product,
  decantsOnly = false,
  selectedVariantId,
  onVariantChange,
}: {
  product: Perfume;
  decantsOnly?: boolean;
  selectedVariantId?: string;
  onVariantChange?: (variantId: string) => void;
}) {
  const variants = decantsOnly
    ? product.variants.filter((variant) => variant.volumeMl < 100)
    : product.variants;
  const [localVariantId, setLocalVariantId] = useState((variants[0] ?? product.variants[0]).id);
  const selected =
    variants.find((variant) => variant.id === (selectedVariantId ?? localVariantId)) ??
    variants[0] ??
    product.variants[0];
  const [added, setAdded] = useState(false);
  const { add, openBag } = useStore();
  return (
    <div className="variant-selector">
      <fieldset>
        <legend>Elegí tu formato</legend>
        <div className="variant-options">
          {variants.map((variant) => (
            <label
              key={variant.id}
              className={`variant-option ${selected.id === variant.id ? "is-selected" : ""} ${variant.availability === "consult" ? "is-unavailable" : ""}`}
            >
              <input
                type="radio"
                name={`variant-${decantsOnly ? "feature" : "detail"}-${product.id}`}
                checked={selected.id === variant.id}
                onChange={() => {
                  if (onVariantChange) onVariantChange(variant.id);
                  else setLocalVariantId(variant.id);
                  setAdded(false);
                }}
              />
              <span>{variant.label}</span>
              {selected.id === variant.id && <Check size={15} aria-hidden="true" />}
              {variant.availability === "low" && <small>Últimas unidades</small>}
              {variant.availability === "consult" && <small>Consultar disponibilidad</small>}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="variant-price" aria-live="polite">
        <strong>{formatPyg(selected.pricePyg)}</strong>
        <span>{formatPyg(selected.pricePerMlPyg)} / ml</span>
      </div>
      <button
        className="button"
        onClick={() => {
          add({
            id: selected.id,
            name: product.name,
            label: selected.label,
            pricePyg: selected.pricePyg,
          });
          setAdded(true);
        }}
      >
        {added ? (
          <>
            <Check size={18} /> Agregado a tu bolsa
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
    </div>
  );
}
