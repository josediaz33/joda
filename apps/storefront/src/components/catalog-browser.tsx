"use client";
import { Suspense, useEffect, useId, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { X, ChevronDown } from "lucide-react";
import type { Product } from "@/lib/catalog/types";
import { formatPyg } from "@joda/ui/format/money";
import { CONSULT_PRICE_LABEL, productPath, startingPrice } from "@/lib/catalog/queries";
import {
  GENDER_LABEL,
  PRICE_RANGES,
  SEGMENT_LABEL,
  catalogFacets,
  clearedFilters,
  filterCatalog,
  isNoindexView,
  parseFilters,
  serializeFilters,
  type CatalogFilters,
  type CategoryFilter,
} from "@/lib/catalog/filters";
import { FilterGroups, QuickFilters } from "./catalog-filters";
import { LocationSearchSync, replaceLocationSearch, useLocationSearch } from "./location-search";
import { useOfferedProducts, useOffers } from "./offers-provider";
import { PerfumeCard, WatchCard } from "./product-cards";
import { useStore } from "./store-provider";
import { useRefocus } from "./use-refocus";

/** «desde Gs. X», o «Consultar precio» si ningún formato lo tiene (WP-S22). */
function priceFrom(product: Product): string {
  const price = startingPrice(product);
  return price === null ? CONSULT_PRICE_LABEL : `desde ${formatPyg(price)}`;
}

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
  onNavigate,
  ...rest
}: {
  href: string;
  className?: string;
  children: React.ReactNode;
  /** Antes de cambiar la URL en el lugar, con el propio enlace. */
  onNavigate?: (link: HTMLAnchorElement) => void;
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
        onNavigate?.(event.currentTarget);
        replaceLocationSearch(href);
      }}
    >
      {children}
    </a>
  );
}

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
  const { active: onSale } = useOffers();
  const filters = useMemo(() => {
    const parsed = parseFilters(params);
    // Sin campaña, «Solo ofertas» no existe: una URL vieja muestra el catálogo completo.
    return onSale ? parsed : { ...parsed, offersOnly: false };
  }, [params, onSale]);
  const filtersTitle = useId();
  const layout = useRef<HTMLDivElement>(null);
  const activeList = useRef<HTMLDivElement>(null);
  const resultCount = useRef<HTMLSpanElement>(null);
  const refocus = useRefocus();

  // Cuántas tarjetas se muestran: vuelve a la primera tanda cuando cambia la lista (filtro, orden, categoría).
  const listKey = serializeFilters(filters);
  const [expanded, setExpanded] = useState({ key: listKey, size: PAGE_SIZE });
  const shownSize = expanded.key === listKey ? expanded.size : PAGE_SIZE;

  const entries = useMemo(
    () => filterCatalog(products, filters, favorites),
    [products, filters, favorites],
  );
  // Cada grupo ofrece solo lo que deja resultados con los demás filtros (incluida la categoría).
  const facets = useMemo(
    () => catalogFacets(products, filters, favorites),
    [products, filters, favorites],
  );
  const { families, brands } = facets;

  // Página estática: la canónica ya es `/catalogo`; las vistas que no se indexan se marcan acá.
  const noindex = isNoindexView(filters);
  useEffect(() => {
    if (!noindex) return;
    const robots = document.createElement("meta");
    robots.name = "robots";
    robots.content = "noindex, follow";
    document.head.appendChild(robots);
    return () => robots.remove();
  }, [noindex]);

  function go(next: Partial<CatalogFilters>) {
    replaceLocationSearch(catalogHref({ ...filters, ...next }));
  }
  /** Filtrar desde abajo de la lista vuelve a su comienzo: la primera tanda está arriba. */
  function filter(next: Partial<CatalogFilters>) {
    go(next);
    const top = layout.current?.getBoundingClientRect().top ?? 0;
    // 80: la cabecera fija (64) y un respiro.
    if (top < 0) window.scrollTo({ top: window.scrollY + top - 80 });
  }
  function tabHref(category: CategoryFilter): string {
    return catalogHref({
      ...filters,
      category,
      // El tamaño cambia de una categoría a otra; género, tipo y familia no aplican a los relojes.
      volume: [],
      gender: category === "relojes" ? [] : filters.gender,
      segment: category === "relojes" ? [] : filters.segment,
      family: category === "relojes" ? [] : filters.family,
    });
  }

  // Una etiqueta por cada valor elegido: quitarla deja los demás.
  const chips: { key: string; text: string; label: string; clear: Partial<CatalogFilters> }[] = [];
  const chip = (key: string, group: string, text: string, clear: Partial<CatalogFilters>) =>
    chips.push({ key, text, label: group ? `${group}: ${text}` : text, clear });
  const without = <T,>(list: readonly T[], value: T) => list.filter((item) => item !== value);
  const named = (options: { key: string; label: string }[], key: string) =>
    options.find((option) => option.key === key)?.label ?? key;
  if (filters.query) chip("q", "", `Búsqueda: ${filters.query}`, { query: "" });
  if (filters.offersOnly) chip("ofertas", "", "En oferta", { offersOnly: false });
  for (const gender of filters.gender)
    chip(`genero-${gender}`, "Género", GENDER_LABEL[gender], {
      gender: without(filters.gender, gender),
    });
  for (const segment of filters.segment)
    chip(`tipo-${segment}`, "Tipo", SEGMENT_LABEL[segment], {
      segment: without(filters.segment, segment),
    });
  for (const volume of filters.volume)
    chip(`volumen-${volume}`, "Tamaño", `${volume} ml`, {
      volume: without(filters.volume, volume),
    });
  if (filters.price)
    chip("precio", "", PRICE_RANGES.find((range) => range.id === filters.price)?.label ?? "", {
      price: "",
    });
  for (const brand of filters.brand)
    chip(`marca-${brand}`, "Marca", named(brands, brand), {
      brand: without(filters.brand, brand),
    });
  for (const family of filters.family)
    chip(`familia-${family}`, "Aroma", named(families, family), {
      family: without(filters.family, family),
    });

  const anyFilter = chips.length > 0;
  const cleared = clearedFilters(filters);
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
          <span ref={resultCount} className="result-count" role="status" tabIndex={-1}>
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
            <ChevronDown size={16} aria-hidden="true" />
          </label>
        </div>
      </div>
      <div className="catalog-layout" ref={layout}>
        <section id="catalog-filters" className="catalog-sidebar" aria-labelledby={filtersTitle}>
          <h2 id={filtersTitle} className="filters-title">
            Filtros
          </h2>
          <FilterGroups
            filters={filters}
            facets={facets}
            onChange={filter}
            defaultOpen={["gender", "segment", "price"]}
          />
        </section>
        <div className="catalog-results">
          <QuickFilters
            filters={filters}
            facets={facets}
            onChange={filter}
            count={count}
            onClear={() => filter(cleared)}
          />
          {/* En escritorio la fila está siempre: elegir el primer filtro no empuja las tarjetas. */}
          <div className="active-filters" ref={activeList} data-empty={!anyFilter || undefined}>
            {anyFilter ? (
              <>
                <ul aria-label="Filtros activos">
                  {chips.map((item, index) => (
                    <li key={item.key}>
                      <button
                        type="button"
                        onClick={(event) => {
                          // El foco pasa a la etiqueta que ocupa su lugar, o a la cantidad.
                          refocus(event.currentTarget, () => {
                            const rest =
                              activeList.current?.querySelectorAll<HTMLElement>("li button");
                            return rest?.[Math.min(index, rest.length - 1)] ?? resultCount.current;
                          });
                          go(item.clear);
                        }}
                        aria-label={`Quitar filtro ${item.label}`}
                      >
                        {item.text}
                        <X size={16} aria-hidden="true" />
                      </button>
                    </li>
                  ))}
                </ul>
                <FilterLink
                  className="text-link"
                  href={catalogHref(cleared)}
                  onNavigate={(link) => refocus(link, () => resultCount.current)}
                >
                  Limpiar todo
                </FilterLink>
              </>
            ) : (
              <p>Sin filtros aplicados</p>
            )}
          </div>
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
                      · {priceFrom(product)}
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
                <FilterLink
                  className="button"
                  href="/catalogo"
                  onNavigate={(link) => refocus(link, () => resultCount.current)}
                >
                  Ver todos los productos
                </FilterLink>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
