"use client";
import { Suspense, useMemo, useState } from "react";
import Link from "next/link";
import { SlidersHorizontal, X, ChevronDown } from "lucide-react";
import type { Product } from "@/lib/catalog/types";
import { formatPyg } from "@joda/ui/format/money";
import { productPath, startingPrice } from "@/lib/catalog/queries";
import {
  GENDER_LABEL,
  PRICE_RANGES,
  SEGMENT_LABEL,
  catalogFacets,
  filterCatalog,
  panelFilterCount,
  parseFilters,
  serializeFilters,
  type CatalogFilters,
  type CategoryFilter,
  type FacetOption,
} from "@/lib/catalog/filters";
import { LocationSearchSync, replaceLocationSearch, useLocationSearch } from "./location-search";
import { useOfferedProducts } from "./offers-provider";
import { PerfumeCard, WatchCard } from "./product-cards";
import { useStore } from "./store-provider";

/** Tarjetas que se dibujan por vez: hidratar las ~100 del catálogo completo bloquea el hilo en un celular (WP-S05). */
export const PAGE_SIZE = 16;
/** Fotos de la primera fila (cuatro columnas en escritorio): se cargan sin diferir. */
const EAGER_IMAGES = 4;

const TABS: readonly { id: CategoryFilter; label: string }[] = [
  { id: "todos", label: "Todo" },
  { id: "perfumes", label: "Perfumes" },
  { id: "decants", label: "Decants" },
  { id: "relojes", label: "Relojes" },
];

const HEADING: Record<CategoryFilter, string> = {
  todos: "Toda la colección",
  perfumes: "Perfumes",
  decants: "Decants",
  relojes: "Relojes",
  favoritos: "Tus favoritos",
};

export function catalogHref(filters: CatalogFilters): string {
  const query = serializeFilters(filters);
  return query ? `/catalogo?${query}` : "/catalogo";
}

/**
 * Enlace que cambia solo la query del catálogo: con un clic simple actualiza la URL en el lugar (sin
 * petición de red); con Ctrl/Cmd/Mayús, botón del medio o sin JavaScript, es un enlace normal.
 */
function FilterLink({
  href,
  className,
  children,
  ...rest
}: {
  href: string;
  className?: string;
  children: React.ReactNode;
  "aria-current"?: "page";
}) {
  return (
    <a
      href={href}
      className={className}
      {...rest}
      onClick={(event) => {
        if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
          return;
        event.preventDefault();
        replaceLocationSearch(href);
      }}
    >
      {children}
    </a>
  );
}

function SelectField({
  label,
  value,
  onChange,
  allLabel,
  options,
  disabled = false,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  allLabel: string;
  options: { value: string; label: string }[];
  disabled?: boolean;
}) {
  return (
    <label className="filter-field">
      <span>{label}</span>
      <select value={value} onChange={(event) => onChange(event.target.value)} disabled={disabled}>
        <option value="">{allLabel}</option>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}

const facetOptions = (facets: FacetOption[]) =>
  facets.map((facet) => ({ value: facet.key, label: `${facet.label} (${facet.count})` }));

/**
 * Catálogo con filtros. Isla de cliente: el HTML exportado ya trae las primeras tarjetas y el estado
 * vive en la URL (`useLocationSearch`, sin Suspense alrededor del contenido); cada cambio de filtro es
 * un `history.replaceState` sin recargar ni pedir nada a la red. Recibe el catálogo serializado; en la Fase 2 (G01) pasa a
 * componentes de servidor.
 */
export function CatalogBrowser({ products: listed }: { products: Product[] }) {
  // Filtro y orden por precio usan el precio vigente (con oferta, si la hay).
  const products = useOfferedProducts(listed);
  const search = useLocationSearch();
  const params = useMemo(() => new URLSearchParams(search), [search]);
  const { favorites } = useStore();
  const filters = useMemo(() => parseFilters((key) => params.get(key)), [params]);
  const [manualPanel, setManualPanel] = useState<boolean | null>(null);
  const activeCount = panelFilterCount(filters);
  const panelOpen = manualPanel ?? (params.get("filtros") === "1" || activeCount > 0);

  // Cuántas tarjetas se muestran: vuelve a la primera tanda cuando cambia la lista (filtro, orden, categoría).
  const listKey = serializeFilters(filters);
  const [expanded, setExpanded] = useState({ key: listKey, size: PAGE_SIZE });
  const shownSize = expanded.key === listKey ? expanded.size : PAGE_SIZE;

  const entries = useMemo(
    () => filterCatalog(products, filters, favorites),
    [products, filters, favorites],
  );
  // Cada desplegable ofrece solo lo que deja resultados con los demás filtros (incluida la categoría).
  const { genders, segments, families, brands, volumes, priceRanges } = useMemo(
    () => catalogFacets(products, filters, favorites),
    [products, filters, favorites],
  );

  function go(next: Partial<CatalogFilters>) {
    replaceLocationSearch(catalogHref({ ...filters, ...next }));
  }
  function tabHref(category: CategoryFilter): string {
    return catalogHref({
      ...filters,
      category,
      // El tamaño cambia de una categoría a otra; género, tipo y familia no aplican a los relojes.
      volume: null,
      gender: category === "relojes" ? "" : filters.gender,
      segment: category === "relojes" ? "" : filters.segment,
      family: category === "relojes" ? "" : filters.family,
    });
  }

  const chips: { key: string; label: string; clear: Partial<CatalogFilters> }[] = [];
  if (filters.query)
    chips.push({ key: "q", label: `Búsqueda: ${filters.query}`, clear: { query: "" } });
  if (filters.gender)
    chips.push({
      key: "genero",
      label: `Género: ${GENDER_LABEL[filters.gender]}`,
      clear: { gender: "" },
    });
  if (filters.segment)
    chips.push({
      key: "tipo",
      label: `Tipo: ${SEGMENT_LABEL[filters.segment]}`,
      clear: { segment: "" },
    });
  if (filters.family)
    chips.push({
      key: "familia",
      label: `Aroma: ${families.find((f) => f.key === filters.family)?.label ?? filters.family}`,
      clear: { family: "" },
    });
  if (filters.brand)
    chips.push({
      key: "marca",
      label: `Marca: ${brands.find((b) => b.key === filters.brand)?.label ?? filters.brand}`,
      clear: { brand: "" },
    });
  if (filters.price)
    chips.push({
      key: "precio",
      label: PRICE_RANGES.find((range) => range.id === filters.price)?.label ?? filters.price,
      clear: { price: "" },
    });
  if (filters.volume !== null)
    chips.push({ key: "volumen", label: `Tamaño: ${filters.volume} ml`, clear: { volume: null } });

  const anyFilter = chips.length > 0;
  const count = entries.length;

  return (
    <section className="catalog-section section" aria-labelledby="collection-title">
      <Suspense fallback={null}>
        <LocationSearchSync />
      </Suspense>
      <div className="section-heading">
        <div>
          <h1 id="collection-title">
            {filters.query ? `Resultados para “${filters.query}”` : HEADING[filters.category]}
          </h1>
          <p>
            {filters.category === "favoritos"
              ? "Guardá lo que te gusta para volver a compararlo."
              : "Elegí el formato. Compará el precio. Hacelo tuyo."}
          </p>
        </div>
      </div>
      <div className="catalog-toolbar">
        <nav className="category-tabs" aria-label="Categorías">
          {TABS.map((tab) => (
            <FilterLink
              key={tab.id}
              href={tabHref(tab.id)}
              className={filters.category === tab.id ? "active" : ""}
              aria-current={filters.category === tab.id ? "page" : undefined}
            >
              {tab.label}
            </FilterLink>
          ))}
        </nav>
        <div className="catalog-controls">
          <button
            className="filter-trigger"
            onClick={() => setManualPanel(!panelOpen)}
            aria-expanded={panelOpen}
            aria-controls="catalog-filters"
          >
            <SlidersHorizontal size={17} aria-hidden="true" /> Filtros
            {activeCount > 0 && (
              <span className="filter-count" aria-label={`${activeCount} activos`}>
                {activeCount}
              </span>
            )}
          </button>
          <span className="result-count" role="status">
            {count} {count === 1 ? "producto" : "productos"}
          </span>
          <label className="sort-control">
            <span className="sr-only">Ordenar productos</span>
            <select
              value={filters.sort}
              onChange={(event) => go({ sort: event.target.value as CatalogFilters["sort"] })}
            >
              <option value="seleccion">Nuestra selección</option>
              <option value="menor">Menor precio</option>
              <option value="mayor">Mayor precio</option>
            </select>
            <ChevronDown size={15} aria-hidden="true" />
          </label>
        </div>
      </div>
      <div id="catalog-filters" className="filter-panel" hidden={!panelOpen}>
        <SelectField
          label="Género"
          value={filters.gender}
          onChange={(gender) => go({ gender: gender as CatalogFilters["gender"] })}
          allLabel="Todos los géneros"
          options={facetOptions(genders)}
          disabled={filters.category === "relojes"}
        />
        <SelectField
          label="Tipo"
          value={filters.segment}
          onChange={(segment) => go({ segment: segment as CatalogFilters["segment"] })}
          allLabel="Todos los tipos"
          options={facetOptions(segments)}
          disabled={filters.category === "relojes"}
        />
        <SelectField
          label="Familia olfativa"
          value={filters.family}
          onChange={(family) => go({ family })}
          allLabel="Todas las familias"
          options={facetOptions(families)}
          disabled={filters.category === "relojes"}
        />
        <SelectField
          label="Marca"
          value={filters.brand}
          onChange={(brand) => go({ brand })}
          allLabel="Todas las marcas"
          options={facetOptions(brands)}
        />
        <SelectField
          label="Rango de precio"
          value={filters.price}
          onChange={(price) => go({ price })}
          allLabel="Cualquier precio"
          options={priceRanges.map((range) => ({ value: range.id, label: range.label }))}
        />
        <SelectField
          label="Tamaño"
          value={filters.volume === null ? "" : String(filters.volume)}
          onChange={(volume) => go({ volume: volume ? Number(volume) : null })}
          allLabel="Todos los tamaños"
          options={volumes.map((ml) => ({ value: String(ml), label: `${ml} ml` }))}
          disabled={filters.category === "relojes"}
        />
      </div>
      {anyFilter && (
        <div className="active-filters">
          <ul aria-label="Filtros activos">
            {chips.map((chip) => (
              <li key={chip.key}>
                <button onClick={() => go(chip.clear)} aria-label={`Quitar filtro ${chip.label}`}>
                  {chip.label}
                  <X size={14} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
          <FilterLink
            className="text-link"
            href={catalogHref({
              ...filters,
              query: "",
              gender: "",
              segment: "",
              family: "",
              brand: "",
              price: "",
              volume: null,
            })}
          >
            Limpiar filtros
          </FilterLink>
        </div>
      )}
      {count ? (
        <>
          <div className="product-grid">
            {entries
              .slice(0, shownSize)
              .map(({ product, options, initial }, index) =>
                product.kind === "perfume" ? (
                  <PerfumeCard
                    key={product.id}
                    product={product}
                    options={options}
                    initial={initial}
                    headingLevel="h2"
                    eagerImage={index < EAGER_IMAGES}
                  />
                ) : (
                  <WatchCard
                    key={product.id}
                    product={product}
                    headingLevel="h2"
                    eagerImage={index < EAGER_IMAGES}
                  />
                ),
              )}
          </div>
          {count > shownSize && (
            <div className="catalog-more">
              <p role="status">
                Mostrando {shownSize} de {count} productos
              </p>
              <button
                className="button"
                onClick={() => setExpanded({ key: listKey, size: shownSize + PAGE_SIZE })}
              >
                Ver más productos
              </button>
            </div>
          )}
          {/* Sin JavaScript no hay «Ver más»: el resto del catálogo va como lista de enlaces en HTML. */}
          <noscript>
            <ul className="catalog-plain-list">
              {/* Sin JavaScript no hay vencimiento posible: precio de catálogo. */}
              {listed.slice(PAGE_SIZE).map((product) => (
                <li key={product.id}>
                  <Link href={productPath(product)} prefetch={false}>
                    {product.brand} {product.name}
                  </Link>{" "}
                  · desde {formatPyg(startingPrice(product))}
                </li>
              ))}
            </ul>
          </noscript>
        </>
      ) : (
        <div className="empty-results">
          <h2>
            {!products.length
              ? "Estamos preparando la colección."
              : filters.category === "favoritos" && !anyFilter
                ? "Tu selección empieza con un favorito."
                : "No encontramos productos con esos filtros."}
          </h2>
          <p>
            {!products.length
              ? "Volvé en unos días para ver perfumes, decants y relojes."
              : filters.category === "favoritos" && !anyFilter
                ? "Tocá el corazón de un producto para guardarlo acá."
                : "Probá con otra búsqueda o quitá algún filtro para ver más."}
          </p>
          {products.length > 0 && (
            <FilterLink className="button" href="/catalogo">
              Ver todos los productos
            </FilterLink>
          )}
        </div>
      )}
    </section>
  );
}
