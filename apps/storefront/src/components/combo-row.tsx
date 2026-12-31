"use client";
// Sección 06 del inicio (WP-S12): combos de decants. Es la tarjeta del catálogo con la foto del combo,
// su nombre encima (en HTML), la lista de perfumes, el tamaño y el precio por separado.
import { useId, useRef, useState } from "react";
import { Check } from "lucide-react";
import { formatPyg } from "@joda/ui/format/money";
import { COMBOS_TEXT } from "@/config/combos";
import {
  COMBO_IMAGE_SIZE,
  comboCartProduct,
  type ComboSizeOption,
  type ResolvedCombo,
} from "@/lib/campaign/combos";
import { CardAvailability } from "./availability";
import { celebrateAdd } from "./celebrate-add";
import { Rail } from "./product-row";
import { useStore } from "./store-provider";
import { PRICE_SWAP, useChangeMotion } from "./use-change-motion";
import { usePhotoReveal } from "./use-photo-reveal";

function ComboCard({ combo }: { combo: ResolvedCombo }) {
  const [ml, setMl] = useState(combo.sizes[0]!.ml);
  const [addedId, setAddedId] = useState<string | null>(null);
  const { add } = useStore();
  const group = useId();
  const size: ComboSizeOption = combo.sizes.find((option) => option.ml === ml) ?? combo.sizes[0]!;
  const added = addedId === size.id;
  const price = useChangeMotion<HTMLDivElement>(size.id, PRICE_SWAP);
  const media = useRef<HTMLDivElement>(null);
  usePhotoReveal(media, combo.image);
  return (
    <article className="product-card combo-card">
      <div className="product-media" ref={media}>
        <img
          src={combo.image}
          alt=""
          width={COMBO_IMAGE_SIZE}
          height={COMBO_IMAGE_SIZE}
          loading="lazy"
          decoding="async"
        />
        <h3 className="combo-title">
          <span>{COMBOS_TEXT.badge}</span> {combo.name}
        </h3>
      </div>
      <div className="product-info">
        <p className="product-meta">{combo.items.join(" · ")}</p>
        <fieldset className="card-formats card-sizes">
          <legend className="sr-only">Tamaño del combo {combo.name}</legend>
          {combo.sizes.map((option) => (
            <label
              key={option.ml}
              className={`card-format ${option.ml === size.ml ? "selected" : ""}`}
            >
              <input
                type="radio"
                name={`combo-${group}`}
                checked={option.ml === size.ml}
                onChange={() => setMl(option.ml)}
              />
              <span>{option.ml} ml</span>
            </label>
          ))}
        </fieldset>
        <div ref={price} className="card-price" aria-live="polite">
          <p className="card-amount">
            <strong>{formatPyg(size.pricePyg)}</strong>
          </p>
          <small>
            {combo.items.length} decants de {size.ml} ml
          </small>
          <span className="offer-before">
            {COMBOS_TEXT.separate} <del>{formatPyg(size.separatePyg)}</del>
          </span>
          <span className="offer-saving">Ahorrás {formatPyg(size.savingPyg)}</span>
        </div>
        <CardAvailability state={size.availability} />
        <button
          className={`card-add ${added ? "added" : ""}`}
          onClick={(event) => {
            celebrateAdd(event.currentTarget);
            add(comboCartProduct(combo, size));
            setAddedId(size.id);
          }}
        >
          {added && <Check size={20} aria-hidden="true" />}
          {added ? "Agregado" : COMBOS_TEXT.button}
          <span className="sr-only">
            {" "}
            el combo {combo.name} de {size.ml} ml
          </span>
        </button>
      </div>
    </article>
  );
}

export function ComboRow({ combos }: { combos: ResolvedCombo[] }) {
  if (!combos.length) return null;
  return (
    <section className="featured section" id="combos" aria-labelledby="combos-title">
      <Rail
        titleId="combos-title"
        title={COMBOS_TEXT.title}
        subtitle={COMBOS_TEXT.subtitle}
        railKey="combos"
      >
        {combos.map((combo) => (
          <li key={combo.id} className="product-rank">
            <ComboCard combo={combo} />
          </li>
        ))}
      </Rail>
    </section>
  );
}
