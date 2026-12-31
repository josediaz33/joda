"use client";
import { useEffect, useId, useRef, useState } from "react";
import { ChevronDown, SlidersHorizontal, Tag, X } from "lucide-react";
import { Dialog } from "radix-ui";
import {
  TOP_BRANDS,
  byCount,
  panelFilterCount,
  visibleBrands,
  type CatalogFacets,
  type CatalogFilters,
  type FacetOption,
} from "@/lib/catalog/filters";
import { useHistoryEntry } from "./use-history-entry";
import { useRefocus } from "./use-refocus";

/** El mismo corte que la regla de `globals.css` que cambia la columna por la fila de accesos. */
const WIDE_SCREEN = "(min-width: 1001px)";

type FilterProps = {
  filters: CatalogFilters;
  facets: CatalogFacets;
  onChange: (next: Partial<CatalogFilters>) => void;
};

type FilterKey = "gender" | "segment" | "volume" | "price" | "family" | "brand";

type Toggle = (facet: FilterKey, key: string, control: HTMLElement) => void;

const chosenKeys = (filters: CatalogFilters, facet: FilterKey): string[] =>
  facet === "price" ? (filters.price ? [filters.price] : []) : filters[facet].map(String);

/** El cambio que hace un clic en una opción: la suma o la quita; el precio es de un solo valor. */
function toggled(filters: CatalogFilters, facet: FilterKey, key: string): Partial<CatalogFilters> {
  if (facet === "price") return { price: filters.price === key ? "" : key };
  const chosen = chosenKeys(filters, facet);
  const next = chosen.includes(key) ? chosen.filter((value) => value !== key) : [...chosen, key];
  if (facet === "volume") return { volume: next.map(Number).sort((a, b) => a - b) };
  return { [facet]: next };
}

/** Una fila: casilla (o botón de opción en el precio), nombre y cantidad. */
function Row({
  option,
  checked,
  radio,
  name,
  onToggle,
}: {
  option: FacetOption;
  checked: boolean;
  radio: boolean;
  name: string;
  onToggle: (control: HTMLInputElement) => void;
}) {
  // Un botón de opción ya marcado no avisa cambios, y el espacio no le hace clic: se quita a mano.
  const removes = radio && checked;
  const space = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== " ") return false;
    event.preventDefault();
    return true;
  };
  return (
    <label className="facet-row">
      <input
        type={radio ? "radio" : "checkbox"}
        name={name}
        checked={checked}
        onChange={(event) => onToggle(event.currentTarget)}
        onClick={removes ? (event) => onToggle(event.currentTarget) : undefined}
        onKeyDown={removes ? space : undefined}
        onKeyUp={removes ? (event) => space(event) && onToggle(event.currentTarget) : undefined}
      />
      <span className="facet-label">{option.label}</span>{" "}
      <span className="facet-count">{option.count}</span>
    </label>
  );
}

function Group({
  title,
  facet,
  options,
  filters,
  open,
  onOpen,
  onToggle,
  before,
  after,
}: {
  title: string;
  facet: FilterKey;
  options: FacetOption[];
  filters: CatalogFilters;
  open: boolean;
  onOpen: (open: boolean) => void;
  onToggle: Toggle;
  before?: React.ReactNode;
  after?: React.ReactNode;
}) {
  const id = useId();
  const chosen = chosenKeys(filters, facet);
  return (
    <div className="facet-group" role="group" aria-labelledby={`${id}t`} data-facet={facet}>
      <h3 id={`${id}t`}>
        <button
          type="button"
          className="facet-toggle"
          aria-expanded={open}
          aria-controls={`${id}b`}
          onClick={() => onOpen(!open)}
        >
          {title}
          <ChevronDown size={20} aria-hidden="true" />
        </button>
      </h3>
      <div id={`${id}b`} className="facet-body" hidden={!open}>
        {before}
        {options.map((option) => (
          <Row
            key={option.key}
            option={option}
            radio={facet === "price"}
            name={`${id}-${facet}`}
            checked={chosen.includes(option.key)}
            onToggle={(control) => onToggle(facet, option.key, control)}
          />
        ))}
        {after}
      </div>
    </div>
  );
}

type GroupState = Pick<Parameters<typeof Group>[0], "filters" | "open" | "onOpen" | "onToggle">;

function BrandGroup({ brands, ...state }: GroupState & { brands: FacetOption[] }) {
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState(false);
  if (!brands.length) return null;
  const long = brands.length > TOP_BRANDS;
  const shown = visibleBrands(brands, { query, expanded, selected: state.filters.brand });
  return (
    <Group
      {...state}
      title="Marca"
      facet="brand"
      options={shown}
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
 * muestra, y en Relojes tampoco los que solo tienen sentido en perfumes (WP-S20). «Solo ofertas»
 * aparece únicamente si hay algo en oferta: fuera de campaña no existe (WP-S29).
 */
export function FilterGroups({
  filters,
  facets,
  onChange,
  defaultOpen,
}: FilterProps & { defaultOpen: readonly FilterKey[] }) {
  const root = useRef<HTMLDivElement>(null);
  const refocus = useRefocus();
  const perfume = filters.category !== "relojes";

  // Un grupo con algo elegido se abre solo y no se vuelve a cerrar sin que lo pidan.
  const [opened, setOpened] = useState<Partial<Record<FilterKey, boolean>>>({});
  const withChoice = (["gender", "segment", "volume", "price", "brand", "family"] as const).filter(
    (facet) => opened[facet] === undefined && chosenKeys(filters, facet).length > 0,
  );
  if (withChoice.length) {
    setOpened({ ...opened, ...Object.fromEntries(withChoice.map((facet) => [facet, true])) });
  }

  // La opción usada puede desaparecer (una marca fuera de las 8): el foco queda en su grupo.
  const toggle: Toggle = (facet, key, control) => {
    refocus(
      control,
      () =>
        root.current?.querySelector<HTMLElement>(`[data-facet="${facet}"] .facet-toggle`) ??
        root.current,
    );
    onChange(toggled(filters, facet, key));
  };
  const state = (facet: FilterKey): GroupState => ({
    filters,
    open: opened[facet] ?? (defaultOpen.includes(facet) || (!perfume && facet === "price")),
    onOpen: (open) => setOpened((current) => ({ ...current, [facet]: open })),
    onToggle: toggle,
  });
  const group = (title: string, facet: FilterKey, options: FacetOption[]) =>
    options.length > 0 && <Group {...state(facet)} title={title} facet={facet} options={options} />;
  return (
    <div className="facet-groups" ref={root} tabIndex={-1}>
      {(facets.offers > 0 || filters.offersOnly) && (
        <label className="facet-offers" data-campaign-only="">
          <Tag size={16} aria-hidden="true" />
          <span>Solo ofertas</span>
          <input
            type="checkbox"
            role="switch"
            checked={filters.offersOnly}
            onChange={(event) => onChange({ offersOnly: event.target.checked })}
          />
        </label>
      )}
      {perfume && group("Género", "gender", facets.genders)}
      {perfume && group("Tipo", "segment", facets.segments)}
      {perfume && group("Tamaño", "volume", facets.volumes)}
      {group("Precio", "price", facets.priceRanges)}
      {/* Cambiar de categoría reinicia el buscador de marca y «Ver más». */}
      <BrandGroup key={filters.category} {...state("brand")} brands={facets.brands} />
      {perfume && group("Familia olfativa", "family", byCount(facets.families))}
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
 * Celular y tableta: fila deslizable, fija al bajar, con «Filtros» (panel inferior). Los filtros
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
  const refocus = useRefocus();
  const chips =
    filters.category === "relojes"
      ? []
      : QUICK.flatMap(({ facet, key }) => {
          const option = facets[QUICK_SOURCE[facet]].find((candidate) => candidate.key === key);
          return option ? [{ facet, option }] : [];
        });
  useHistoryEntry(open, () => setOpen(false));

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
        <Dialog.Trigger ref={more} className="quick-chip quick-more">
          <SlidersHorizontal size={16} aria-hidden="true" />
          <span>
            Filtros
            {active > 0 && (
              <>
                {" "}
                ({active}
                <span className="sr-only"> {active === 1 ? "activo" : "activos"}</span>)
              </>
            )}
          </span>
        </Dialog.Trigger>
        {chips.length > 0 && (
          <div className="quick-scroll" role="group" aria-label="Accesos rápidos">
            {chips.map(({ facet, option }) => (
              <button
                key={`${facet}-${option.key}`}
                type="button"
                className="quick-chip"
                aria-pressed={chosenKeys(filters, facet).includes(option.key)}
                onClick={(event) => {
                  refocus(event.currentTarget, () => more.current);
                  onChange(toggled(filters, facet, option.key));
                }}
              >
                {option.label}
              </button>
            ))}
          </div>
        )}
      </div>
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-overlay filter-overlay" />
        <Dialog.Content className="filter-sheet" aria-describedby={undefined}>
          <span className="sheet-grip" aria-hidden="true" />
          <div className="sheet-head">
            <Dialog.Title>Filtros</Dialog.Title>
            <Dialog.Close className="icon-button" aria-label="Cerrar filtros">
              <X size={24} aria-hidden="true" />
            </Dialog.Close>
          </div>
          <div className="sheet-body">
            <FilterGroups {...props} defaultOpen={["gender"]} />
          </div>
          <div className="sheet-foot">
            <button type="button" className="button button-outline" onClick={onClear}>
              Limpiar
            </button>
            <Dialog.Close className="button">
              Ver {count} {count === 1 ? "producto" : "productos"}
            </Dialog.Close>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
