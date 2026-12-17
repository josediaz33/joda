"use client";
import { useMemo, useState, useRef } from "react";
import Link from "next/link";
import { Dialog } from "radix-ui";
import { SlidersHorizontal, X, Check, ChevronDown } from "lucide-react";
import type { Product, Watch } from "@/lib/catalog/types";
import { PerfumeCard, WatchCard, ProductImage } from "./product-cards";
import { VariantSelector } from "./variant-selector";
import { useStore } from "./store-provider";
import { formatPyg } from "@joda/ui/format/money";
function WatchDetails({ product }: { product: Watch }) {
  const { add, openBag } = useStore();
  const [added, setAdded] = useState(false);
  return (
    <>
      <dl className="watch-spec">
        <div>
          <dt>Movimiento</dt>
          <dd>{product.movement}</dd>
        </div>
        <div>
          <dt>Diámetro</dt>
          <dd>{product.diameter}</dd>
        </div>
      </dl>
      <div className="variant-price">
        <strong>{formatPyg(product.pricePyg)}</strong>
      </div>
      <button
        className="button"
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
    </>
  );
}
const normalize = (value: string) =>
  value
    .toLocaleLowerCase("es")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
export function Catalog({
  products,
  category = "todos",
  initialQuery = "",
  initialFamily = "todos",
  initialVolume,
  initialFiltersOpen = false,
}: {
  products: Product[];
  category?: string;
  initialQuery?: string;
  initialFamily?: string;
  initialVolume?: number;
  initialFiltersOpen?: boolean;
}) {
  const [selected, setSelected] = useState<Product | null>(null);
  const [sort, setSort] = useState("seleccion");
  const [filtersOpen, setFiltersOpen] = useState(initialFiltersOpen);
  const [family, setFamily] = useState(initialFamily);
  const [variants, setVariants] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      products
        .filter((product) => product.kind === "perfume")
        .map((product) => {
          const available = product.variants.filter(
            (variant) => variant.available && (category !== "decants" || variant.volumeMl < 100),
          );
          return [
            product.id,
            (
              available.find((variant) => variant.volumeMl === initialVolume) ??
              available[0] ??
              product.variants[0]
            ).id,
          ];
        }),
    ),
  );
  function changeVariant(productId: string, variantId: string) {
    setVariants((current) => ({ ...current, [productId]: variantId }));
  }
  const returnFocus = useRef<HTMLElement | null>(null);
  const { favorites } = useStore();
  const currentCategory = ["perfumes", "decants", "relojes", "favoritos"].includes(category)
    ? category
    : "todos";
  const filtered = useMemo(() => {
    const matches = products.filter(
      (product) =>
        (currentCategory === "todos" ||
          (currentCategory === "favoritos"
            ? favorites.includes(product.id)
            : currentCategory === "relojes"
              ? product.kind === "watch"
              : product.kind === "perfume")) &&
        (family === "todos" ||
          (product.kind === "perfume" && normalize(product.family).includes(family))) &&
        normalize(initialQuery)
          .trim()
          .split(/\s+/)
          .every((term) =>
            normalize(
              product.name +
                " " +
                (product.kind === "perfume"
                  ? `${product.family} perfume perfumes fragancia fragancias decant decants sellado sellados ${product.variants.map((variant) => `${variant.label} ${variant.volumeMl}ml`).join(" ")}`
                  : `${product.movement} ${product.diameter} reloj relojes relojería`),
            ).includes(term),
          ),
    );
    if (sort !== "seleccion")
      matches.sort((a, b) => {
        const amountA = BigInt(
          a.kind === "perfume"
            ? (a.variants.find((v) => v.id === variants[a.id]) ?? a.variants[0]).pricePyg
            : a.pricePyg,
        );
        const amountB = BigInt(
          b.kind === "perfume"
            ? (b.variants.find((v) => v.id === variants[b.id]) ?? b.variants[0]).pricePyg
            : b.pricePyg,
        );
        return (amountA < amountB ? -1 : amountA > amountB ? 1 : 0) * (sort === "menor" ? 1 : -1);
      });
    return matches;
  }, [products, currentCategory, family, initialQuery, sort, favorites, variants]);
  function selectProduct(product: Product) {
    returnFocus.current = document.activeElement as HTMLElement;
    setSelected(product);
  }
  return (
    <section className="catalog-section section" id="coleccion" aria-labelledby="collection-title">
      <div className="section-heading">
        <div>
          <h2 id="collection-title">
            {currentCategory === "favoritos"
              ? "Tus favoritos"
              : initialQuery
                ? `Resultados para “${initialQuery}”`
                : "Encontrá tu próxima elección"}
          </h2>
          <p>
            {currentCategory === "favoritos"
              ? "Guardá lo que te gusta para volver a compararlo."
              : "Elegí el formato. Compará el precio. Hacelo tuyo."}
          </p>
        </div>
        <span className="result-count" role="status">
          {filtered.length} {filtered.length === 1 ? "producto" : "productos"}
        </span>
      </div>
      <div className="catalog-toolbar">
        <nav className="category-tabs" aria-label="Filtrar colección">
          {[
            ["todos", "Todo"],
            ["perfumes", "Perfumes"],
            ["decants", "Decants"],
            ["relojes", "Relojes"],
          ].map(([id, label]) => (
            <Link
              key={id}
              href={`/?categoria=${id}${initialQuery ? `&q=${encodeURIComponent(initialQuery)}` : ""}#coleccion`}
              scroll={false}
              className={currentCategory === id ? "active" : ""}
              aria-current={currentCategory === id ? "page" : undefined}
            >
              {label}
            </Link>
          ))}
        </nav>
        <div className="catalog-controls">
          <button
            className="filter-trigger"
            onClick={() => setFiltersOpen(!filtersOpen)}
            aria-expanded={filtersOpen}
            aria-controls="catalog-filters"
          >
            <SlidersHorizontal size={17} /> Filtros
            {family !== "todos" && <span className="filter-count">1</span>}
          </button>
          <label className="sort-control">
            <span className="sr-only">Ordenar productos</span>
            <select value={sort} onChange={(event) => setSort(event.target.value)}>
              <option value="seleccion">Nuestra selección</option>
              <option value="menor">Menor precio</option>
              <option value="mayor">Mayor precio</option>
            </select>
            <ChevronDown size={15} />
          </label>
        </div>
      </div>
      {filtersOpen && (
        <div id="catalog-filters" className="filter-panel">
          <label>
            Familia olfativa
            <select
              value={family}
              onChange={(event) => setFamily(event.target.value)}
              disabled={currentCategory === "relojes"}
            >
              <option value="todos">Todos los aromas</option>
              <option value="fresca">Frescos</option>
              <option value="floral">Florales</option>
              <option value="amaderada">Amaderados</option>
              <option value="ambar">Ámbar</option>
            </select>
          </label>
          <button className="text-link" onClick={() => setFamily("todos")}>
            Limpiar filtros
          </button>
        </div>
      )}
      {(family !== "todos" || initialQuery) && (
        <div className="active-filters">
          {family !== "todos" && (
            <button onClick={() => setFamily("todos")}>
              Aroma: {family}
              <X size={14} />
            </button>
          )}
          {initialQuery && (
            <Link href={`/?categoria=${currentCategory}#coleccion`}>
              Búsqueda: {initialQuery}
              <X size={14} />
            </Link>
          )}
        </div>
      )}
      {filtered.length ? (
        <div className="product-grid">
          {filtered.map((product) =>
            product.kind === "perfume" ? (
              <PerfumeCard
                key={product.id}
                product={product}
                decantsOnly={currentCategory === "decants"}
                selectedVariantId={variants[product.id]}
                onVariantChange={(variantId) => changeVariant(product.id, variantId)}
                onSelect={() => selectProduct(product)}
              />
            ) : (
              <WatchCard
                key={product.id}
                product={product}
                onSelect={() => selectProduct(product)}
              />
            ),
          )}
        </div>
      ) : (
        <div className="empty-results">
          <h3>
            {!products.length
              ? "Estamos preparando la colección."
              : currentCategory === "favoritos"
                ? "Tu selección empieza con un favorito."
                : "No encontramos productos con esos filtros."}
          </h3>
          <p>
            {!products.length
              ? "Volvé en unos días para ver perfumes, decants y relojes."
              : currentCategory === "favoritos"
                ? "Tocá el corazón de un producto para guardarlo acá."
                : "Probá con otro aroma o volvé a explorar la colección completa."}
          </p>
          <Link href="/#coleccion" className="button">
            Ver todos los productos
          </Link>
          {family !== "todos" && (
            <button className="text-link" onClick={() => setFamily("todos")}>
              Quitar filtro de aroma
            </button>
          )}
        </div>
      )}
      <Dialog.Root
        open={!!selected}
        onOpenChange={(open) => {
          if (!open) setSelected(null);
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="dialog-overlay" />
          <Dialog.Content
            className="product-dialog"
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              returnFocus.current?.focus();
            }}
          >
            {selected && (
              <>
                <Dialog.Close className="icon-button close-product" aria-label="Cerrar detalle">
                  <X size={22} />
                </Dialog.Close>
                <div className="product-dialog-image">
                  <ProductImage product={selected} sizes="(max-width: 700px) 90vw, 450px" />
                </div>
                <div className="product-dialog-info">
                  <Dialog.Title>{selected.name}</Dialog.Title>
                  <Dialog.Description>{selected.description}</Dialog.Description>
                  {selected.kind === "perfume" ? (
                    <VariantSelector
                      key={selected.id}
                      product={selected}
                      decantsOnly={currentCategory === "decants"}
                      selectedVariantId={variants[selected.id]}
                      onVariantChange={(variantId) => changeVariant(selected.id, variantId)}
                    />
                  ) : (
                    <WatchDetails product={selected} />
                  )}
                </div>
              </>
            )}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </section>
  );
}
