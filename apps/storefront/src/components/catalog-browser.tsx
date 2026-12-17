"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { SlidersHorizontal, X, ChevronDown } from "lucide-react";
import type { Product } from "@/lib/catalog/types";
import {
  PRICE_RANGES,
  brandFacets,
  familyFacets,
  filterCatalog,
  panelFilterCount,
  parseFilters,
  serializeFilters,
  volumeFacets,
  type CatalogFilters,
  type CategoryFilter,
  type FacetOption,
} from "@/lib/catalog/filters";
import { PerfumeCard, WatchCard } from "./product-cards";
import { useStore } from "./store-provider";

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
 * Catálogo con filtros. Isla de cliente: el HTML exportado es estático, así que
 * el estado vive en la URL (`useSearchParams`, dentro de un `Suspense`) y cada
 * cambio de filtro es un `router.replace` sin recargar. Recibe el catálogo
 * serializado; en la Fase 2 (G01) pasa a componentes de servidor.
 */
export function CatalogBrowser({ products }: { products: Product[] }) {
  const router = useRouter();
  const params = useSearchParams();
  const { favorites } = useStore();
  const filters = useMemo(() => parseFilters((key) => params.get(key)), [params]);
  const [manualPanel, setManualPanel] = useState<boolean | null>(null);
  const activeCount = panelFilterCount(filters);
  const panelOpen = manualPanel ?? (params.get("filtros") === "1" || activeCount > 0);

  const entries = useMemo(
    () => filterCatalog(products, filters, favorites),
    [products, filters, favorites],
  );
  const families = useMemo(() => familyFacets(products), [products]);
  const brands = useMemo(() => brandFacets(products), [products]);
  const volumes = useMemo(
    () => volumeFacets(products, filters.category),
    [products, filters.category],
  );

  function go(next: Partial<CatalogFilters>) {
    router.replace(catalogHref({ ...filters, ...next }), { scroll: false });
  }
  function tabHref(category: CategoryFilter): string {
    return catalogHref({
      ...filters,
      category,
      // El tamaño cambia de una categoría a otra; la familia no aplica a los relojes.
      volume: null,
      family: category === "relojes" ? "" : filters.family,
    });
  }

  const chips: { key: string; label: string; clear: Partial<CatalogFilters> }[] = [];
  if (filters.query)
    chips.push({ key: "q", label: `Búsqueda: ${filters.query}`, clear: { query: "" } });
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
            <Link
              key={tab.id}
              href={tabHref(tab.id)}
              replace
              scroll={false}
              prefetch={false}
              className={filters.category === tab.id ? "active" : ""}
              aria-current={filters.category === tab.id ? "page" : undefined}
            >
              {tab.label}
            </Link>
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
          options={PRICE_RANGES.map((range) => ({ value: range.id, label: range.label }))}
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
          <Link
            className="text-link"
            href={catalogHref({
              ...filters,
              query: "",
              family: "",
              brand: "",
              price: "",
              volume: null,
            })}
            replace
            scroll={false}
            prefetch={false}
          >
            Limpiar filtros
          </Link>
        </div>
      )}
      {count ? (
        <div className="product-grid">
          {entries.map(({ product, options, initial }) =>
            product.kind === "perfume" ? (
              <PerfumeCard
                key={product.id}
                product={product}
                options={options}
                initial={initial}
                headingLevel="h2"
              />
            ) : (
              <WatchCard key={product.id} product={product} headingLevel="h2" />
            ),
          )}
        </div>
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
            <Link className="button" href="/catalogo" replace scroll={false}>
              Ver todos los productos
            </Link>
          )}
        </div>
      )}
    </section>
  );
}
