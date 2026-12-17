"use client";
import { useState } from "react";
import { Heart, Plus, Check, ArrowUpRight } from "lucide-react";
import type { Perfume, Product, Watch } from "@/lib/catalog/types";
import { formatPyg } from "@joda/ui/format/money";
import { useStore } from "./store-provider";
/** Foto del producto o, sin foto real, un placeholder neutro con el nombre. */
export function ProductImage({ product, sizes }: { product: Product; sizes: string }) {
  if (!product.image)
    return (
      <div className="product-placeholder" role="img" aria-label={product.name}>
        <span aria-hidden="true">JODA</span>
      </div>
    );
  // Sin servidor no hay optimizador de Next (ADR-027): las variantes webp ya las generó
  // el script del catálogo, y `srcSet` + `sizes` dejan elegir al navegador.
  return (
    <img
      src={product.image.src}
      srcSet={product.image.srcSet}
      sizes={sizes}
      alt={product.imageAlt}
      width={product.image.width}
      height={product.image.height}
      loading="lazy"
      decoding="async"
    />
  );
}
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
export function PerfumeCard({
  product,
  onSelect,
  decantsOnly,
  selectedVariantId,
  onVariantChange,
}: {
  product: Perfume;
  onSelect: () => void;
  decantsOnly?: boolean;
  selectedVariantId?: string;
  onVariantChange: (variantId: string) => void;
}) {
  const options = decantsOnly ? product.variants.filter((v) => v.volumeMl < 100) : product.variants;
  const variant =
    options.find((v) => v.id === selectedVariantId) ?? options[0] ?? product.variants[0];
  const [addedVariantId, setAddedVariantId] = useState<string | null>(null);
  const added = addedVariantId === variant.id;
  const { add } = useStore();
  return (
    <article className="product-card">
      <div className="product-media">
        <button
          onClick={onSelect}
          className="product-image-button"
          aria-label={`Ver formatos de ${product.name}`}
        >
          <ProductImage product={product} sizes="(max-width: 700px) 46vw, 24vw" />
        </button>
        <Favorite id={product.id} name={product.name} />
        <span className="format-label">{decantsOnly ? "Decant" : "Sellado + decant"}</span>
      </div>
      <div className="product-info">
        <h3>
          <button onClick={onSelect}>{product.name}</button>
        </h3>
        <p className="product-meta">{product.family}</p>
        <fieldset className="card-formats">
          <legend className="sr-only">Formato de {product.name}</legend>
          {options.map((option) => (
            <label
              key={option.id}
              className={`card-format ${variant.id === option.id ? "selected" : ""}`}
              title={
                option.availability === "consult"
                  ? `${option.label}: consultar disponibilidad`
                  : option.label
              }
            >
              <input
                type="radio"
                name={`card-${product.id}`}
                checked={variant.id === option.id}
                onChange={() => {
                  onVariantChange(option.id);
                  setAddedVariantId(null);
                }}
              />
              <span>{option.volumeMl} ml</span>
            </label>
          ))}
        </fieldset>
        <div className="card-price" aria-live="polite">
          <strong>{formatPyg(variant.pricePyg)}</strong>
          <small>{formatPyg(variant.pricePerMlPyg)} / ml</small>
        </div>
        <button
          className={`card-add ${added ? "added" : ""}`}
          onClick={() => {
            add({
              id: variant.id,
              name: product.name,
              label: variant.label,
              pricePyg: variant.pricePyg,
            });
            setAddedVariantId(variant.id);
          }}
        >
          {added ? <Check size={17} /> : <Plus size={17} />} {added ? "Agregado" : "Agregar"}
        </button>
      </div>
    </article>
  );
}
export function WatchCard({ product, onSelect }: { product: Watch; onSelect: () => void }) {
  const { add } = useStore();
  const [added, setAdded] = useState(false);
  return (
    <article className="product-card">
      <div className="product-media">
        <button
          onClick={onSelect}
          className="product-image-button"
          aria-label={`Ver detalles de ${product.name}`}
        >
          <ProductImage product={product} sizes="(max-width: 700px) 46vw, 24vw" />
        </button>
        <Favorite id={product.id} name={product.name} />
        <span className="format-label">Relojería</span>
      </div>
      <div className="product-info">
        <h3>
          <button onClick={onSelect}>{product.name}</button>
        </h3>
        <p className="product-meta">{product.brand}</p>
        <button onClick={onSelect} className="card-details">
          Ver especificaciones <ArrowUpRight size={15} />
        </button>
        <div className="card-price">
          <strong>{formatPyg(product.pricePyg)}</strong>
          <small>Por unidad</small>
        </div>
        <button
          className={`card-add ${added ? "added" : ""}`}
          onClick={() => {
            add({
              id: product.id,
              name: product.name,
              label: "Unidad",
              pricePyg: product.pricePyg,
            });
            setAdded(true);
          }}
        >
          {added ? <Check size={17} /> : <Plus size={17} />} {added ? "Agregado" : "Agregar"}
        </button>
      </div>
    </article>
  );
}
