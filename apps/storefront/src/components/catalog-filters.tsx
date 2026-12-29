"use client";
import { useEffect, useId, useRef, useState } from "react";
import { SlidersHorizontal, X } from "lucide-react";
import { Dialog } from "radix-ui";
import {
  TOP_BRANDS,
  panelFilterCount,
  visibleBrands,
  type CatalogFacets,
  type CatalogFilters,
  type FacetOption,
} from "@/lib/catalog/filters";
import { useRefocus } from "./use-refocus";

/** El mismo corte que la regla de `globals.css` que cambia la columna por la fila de accesos. */
const WIDE_SCREEN = "(min-width: 1001px)";

type FilterProps = {
  filters: CatalogFilters;
  facets: CatalogFacets;
  onChange: (next: Partial<CatalogFilters>) => void;
};

type FilterKey = "gender" | "segment" | "volume" | "price" | "family" | "brand";

type Toggle = (next: Partial<CatalogFilters>, facet: FilterKey, button: HTMLButtonElement) => void;

/** El cambio que hace un clic en una opción: la aplica o, si ya estaba, la quita. */
function toggled(filters: CatalogFilters, facet: FilterKey, key: string): Partial<CatalogFilters> {
  if (facet === "volume") return { volume: filters.volume === Number(key) ? null : Number(key) };
  return { [facet]: filters[facet] === key ? "" : key };
}

const selectedKey = (filters: CatalogFilters, facet: FilterKey) => String(filters[facet] ?? "");

function FacetButton({
  option,
  pressed,
  onClick,
}: {
  option: FacetOption;
  pressed: boolean;
  onClick: (button: HTMLButtonElement) => void;
}) {
  return (
    <button
      type="button"
      className="facet-option"
      aria-pressed={pressed}
      onClick={(event) => onClick(event.currentTarget)}
    >
      <span>{option.label}</span> <span className="facet-count">{option.count}</span>
    </button>
  );
}

function Group({
  title,
  facet,
  options,
  rows = false,
  filters,
  onToggle,
  before,
  after,
}: {
  title: string;
  facet: FilterKey;
  options: FacetOption[];
  /** Una opción por línea, para las etiquetas largas. */
  rows?: boolean;
  filters: CatalogFilters;
  onToggle: Toggle;
  before?: React.ReactNode;
  after?: React.ReactNode;
}) {
  const titleId = useId();
  const selected = selectedKey(filters, facet);
  return (
    <div className="facet-group" role="group" aria-labelledby={titleId} data-facet={facet}>
      <h3 id={titleId} tabIndex={-1}>
        {title}
      </h3>
      {before}
      <div className={rows ? "facet-options is-rows" : "facet-options"}>
        {options.map((option) => (
          <FacetButton
            key={option.key}
            option={option}
            pressed={selected === option.key}
            onClick={(button) => onToggle(toggled(filters, facet, option.key), facet, button)}
          />
        ))}
      </div>
      {after}
    </div>
  );
}

function BrandGroup({
  filters,
  facets,
  onToggle,
}: Pick<FilterProps, "filters" | "facets"> & { onToggle: Toggle }) {
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState(false);
  const { brands } = facets;
  if (!brands.length) return null;
  const long = brands.length > TOP_BRANDS;
  const shown = visibleBrands(brands, { query, expanded, selected: filters.brand });
  return (
    <Group
      title="Marca"
      facet="brand"
      options={shown}
      rows
      filters={filters}
      onToggle={onToggle}
      before={
        (long || query) && (
          <>
            <input
              type="search"
              className="brand-search"
              aria-label="Buscar marca"
              placeholder="Buscar marca"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
            <p className="facet-empty" role="status">
              {shown.length ? "" : "No hay marcas con ese nombre."}
            </p>
          </>
        )
      }
      after={
        long &&
        !query && (
          <button
            type="button"
            className="text-link facet-more"
            aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}
          >
            {expanded ? "Ver menos" : "Ver más"}
          </button>
        )
      }
    />
  );
}

/**
 * Los grupos de filtros (columna de escritorio y panel de celular). Un grupo sin opciones no se
 * muestra, y en Relojes tampoco los que solo tienen sentido en perfumes (WP-S20).
 */
export function FilterGroups({ filters, facets, onChange }: FilterProps) {
  const root = useRef<HTMLDivElement>(null);
  const refocus = useRefocus();
  // La opción usada puede desaparecer (una marca fuera de las 8): el foco queda en su grupo.
  const toggle: Toggle = (next, facet, button) => {
    refocus(
      button,
      () => root.current?.querySelector<HTMLElement>(`[data-facet="${facet}"] h3`) ?? root.current,
    );
    onChange(next);
  };
  const perfume = filters.category !== "relojes";
  const group = (title: string, facet: FilterKey, options: FacetOption[], rows = false) =>
    options.length > 0 && (
      <Group
        title={title}
        facet={facet}
        options={options}
        rows={rows}
        filters={filters}
        onToggle={toggle}
      />
    );
  return (
    <div className="facet-groups" ref={root} tabIndex={-1}>
      {perfume && group("Género", "gender", facets.genders)}
      {perfume && group("Tipo", "segment", facets.segments)}
      {perfume && group("Tamaño", "volume", facets.volumes)}
      {group("Precio", "price", facets.priceRanges, true)}
      {perfume && group("Familia olfativa", "family", facets.families)}
      {/* Cambiar de categoría reinicia el buscador de marca y «Ver más». */}
      <BrandGroup key={filters.category} filters={filters} facets={facets} onToggle={toggle} />
    </div>
  );
}

/** Accesos rápidos del celular, en el orden pedido. */
const QUICK: readonly { facet: "gender" | "segment" | "volume"; key: string }[] = [
  { facet: "gender", key: "masculino" },
  { facet: "gender", key: "femenino" },
  { facet: "gender", key: "unisex" },
  { facet: "segment", key: "arabe" },
  { facet: "segment", key: "disenador" },
  { facet: "segment", key: "nicho" },
  { facet: "volume", key: "3" },
  { facet: "volume", key: "5" },
  { facet: "volume", key: "10" },
];

const QUICK_SOURCE = { gender: "genders", segment: "segments", volume: "volumes" } as const;

/**
 * Celular y tableta: fila deslizable, fija al bajar, con «Más filtros» (panel inferior). Los filtros
 * se aplican al tocarlos; «Ver N productos» solo cierra el panel.
 */
export function QuickFilters({
  count,
  onClear,
  ...props
}: FilterProps & { count: number; onClear: () => void }) {
  const { filters, facets, onChange } = props;
  const [open, setOpen] = useState(false);
  const active = panelFilterCount(filters);
  const more = useRef<HTMLButtonElement>(null);
  const done = useRef<HTMLButtonElement>(null);
  const refocus = useRefocus();
  const chips =
    filters.category === "relojes"
      ? []
      : QUICK.flatMap(({ facet, key }) => {
          const option = facets[QUICK_SOURCE[facet]].find((candidate) => candidate.key === key);
          return option ? [{ facet, option }] : [];
        });

  // Al ensanchar la ventana aparece la columna: el panel no puede quedar abierto y oculto.
  useEffect(() => {
    if (!open) return;
    const media = window.matchMedia?.(WIDE_SCREEN);
    const close = () => media?.matches && setOpen(false);
    media?.addEventListener?.("change", close);
    return () => media?.removeEventListener?.("change", close);
  }, [open]);

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <div className="quick-filters">
        <Dialog.Trigger ref={more} className="facet-option quick-more">
          <SlidersHorizontal size={16} aria-hidden="true" /> Más filtros
          {active > 0 && (
            <span className="filter-count">
              {active}
              <span className="sr-only"> activos</span>
            </span>
          )}
        </Dialog.Trigger>
        {chips.length > 0 && (
          <div className="quick-scroll" role="group" aria-label="Accesos rápidos">
            {chips.map(({ facet, option }) => (
              <FacetButton
                key={`${facet}-${option.key}`}
                option={option}
                pressed={selectedKey(filters, facet) === option.key}
                onClick={(button) => {
                  refocus(button, () => more.current);
                  onChange(toggled(filters, facet, option.key));
                }}
              />
            ))}
          </div>
        )}
      </div>
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-overlay" />
        <Dialog.Content className="filter-sheet" aria-describedby={undefined}>
          <div className="sheet-head">
            <Dialog.Title>Filtros</Dialog.Title>
            <Dialog.Close className="icon-button" aria-label="Cerrar filtros">
              <X size={24} aria-hidden="true" />
            </Dialog.Close>
          </div>
          <div className="sheet-body">
            <FilterGroups {...props} />
          </div>
          <div className="sheet-foot">
            {(active > 0 || filters.query) && (
              <button
                type="button"
                className="text-link"
                onClick={(event) => {
                  refocus(event.currentTarget, () => done.current);
                  onClear();
                }}
              >
                Limpiar todo
              </button>
            )}
            <Dialog.Close ref={done} className="button">
              Ver {count} {count === 1 ? "producto" : "productos"}
            </Dialog.Close>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
