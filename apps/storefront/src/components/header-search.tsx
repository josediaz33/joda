"use client";
import { Suspense, useEffect, useId, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ChevronRight, Search } from "lucide-react";
import { DEFAULT_FILTERS, filterCatalog } from "@/lib/catalog/filters";
import { productPath } from "@/lib/catalog/queries";
import { withOffer } from "@/lib/campaign/offers";
import { loadSearch, type SearchData } from "@/lib/search/load";
import { useOffers } from "./offers-provider";
import { SearchResults, type SearchGroup, type SearchOption } from "./search-results";

const MAX_RESULTS = 8;

const catalogSearch = (query: string) =>
  query ? `/catalogo?q=${encodeURIComponent(query)}` : "/catalogo";

/** Clic que abre en otra pestaña o ventana: el panel se queda como está. */
const isModified = (event: React.MouseEvent) =>
  event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey;

function SearchForm({ initial }: { initial: string }) {
  const router = useRouter();
  const [value, setValue] = useState(initial);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [data, setData] = useState<SearchData | null>(null);
  const [failed, setFailed] = useState(false);
  const { offers, active: campaign, hasCombos, navLabel } = useOffers();
  const listId = `${useId()}search`;

  const query = value.trim();
  const found = useMemo(() => (data && query ? data.search(query) : []), [data, query]);
  // Lo que mostraría la página del catálogo con el mismo texto (coincidencia literal).
  const inCatalog = useMemo(
    () => (data && query ? filterCatalog(data.products, { ...DEFAULT_FILTERS, query }).length : 0),
    [data, query],
  );

  const productOption = (product: SearchData["products"][number]): SearchOption => ({
    href: productPath(product),
    product: withOffer(product, offers),
  });
  const groups: SearchGroup[] = [];
  if (data && !query) {
    if (data.suggested.length) {
      groups.push({ label: "Los más pedidos", options: data.suggested.map(productOption) });
    }
    groups.push({
      label: "Explorar",
      options: [
        { label: "Perfumes", href: "/catalogo?categoria=perfumes" },
        { label: "Decants", href: "/catalogo?categoria=decants" },
        { label: "Relojes", href: "/catalogo?categoria=relojes" },
        ...(hasCombos ? [{ label: "Combos", href: "/#combos" }] : []),
        ...(campaign ? [{ label: navLabel, href: "/#ofertas" }] : []),
      ],
    });
  } else if (data) {
    if (found.length) {
      groups.push({
        label: "Productos",
        options: found.slice(0, MAX_RESULTS).map(productOption),
      });
    }
    groups.push({
      label: "Catálogo",
      options: [
        inCatalog
          ? {
              label: `Ver ${inCatalog === 1 ? "el resultado" : `los ${inCatalog} resultados`} en el catálogo`,
              href: catalogSearch(query),
            }
          : { label: "Ver todo el catálogo", href: "/catalogo" },
      ],
    });
  }
  const options = groups.flatMap((group) => group.options);

  function show() {
    setOpen(true);
    if (data) return;
    setFailed(false);
    loadSearch().then(setData, () => setFailed(true));
  }
  function close() {
    setOpen(false);
    setActive(-1);
  }
  function leave() {
    close();
    (document.activeElement as HTMLElement | null)?.blur();
  }
  function go(href: string) {
    leave();
    router.push(href);
  }

  // Atrás/adelante con el panel abierto: la página cambió por debajo.
  useEffect(() => {
    window.addEventListener("popstate", close);
    return () => window.removeEventListener("popstate", close);
  }, []);

  useEffect(() => {
    if (active >= 0) {
      document.getElementById(`${listId}-${active}`)?.scrollIntoView?.({ block: "nearest" });
    }
  }, [active, listId]);

  function onKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!open) return show();
      if (!options.length) return;
      const step = event.key === "ArrowDown" ? 1 : -1;
      setActive((current) =>
        current < 0 && step < 0
          ? options.length - 1
          : (current + step + options.length) % options.length,
      );
    } else if (event.key === "Enter" && open && options[active]) {
      event.preventDefault();
      go(options[active].href);
    } else if (event.key === "Escape") {
      // El primer Escape cierra la lista; el segundo limpia el campo.
      event.preventDefault();
      if (open) close();
      else setValue("");
    } else if (event.key === "Tab") {
      close();
    }
  }

  const status = !open
    ? ""
    : failed
      ? "No pudimos cargar las sugerencias. Presioná Enter para buscar en el catálogo."
      : !data
        ? "Cargando…"
        : query && !found.length
          ? `No encontramos «${query}». Probá con otra palabra.`
          : "";

  return (
    <div
      className={`search-box ${open ? "is-open" : ""}`}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) close();
      }}
    >
      <div className="search-surface">
        <form
          className="header-search"
          action="/catalogo"
          role="search"
          onSubmit={(event) => {
            event.preventDefault();
            // Una búsqueda de solo espacios no es una búsqueda: queda el campo limpio.
            setValue(query);
            // Con un error de tipeo el catálogo quedaría vacío: se abre el primer resultado.
            go(found[0] && !inCatalog ? productPath(found[0]) : catalogSearch(query));
          }}
        >
          <label className="sr-only" htmlFor="site-search">
            Buscar perfumes, aromas o relojes
          </label>
          <Search size={20} aria-hidden="true" />
          <input
            id="site-search"
            name="q"
            type="search"
            role="combobox"
            aria-expanded={open}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={open && options[active] ? `${listId}-${active}` : undefined}
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="search"
            value={value}
            onChange={(event) => {
              setValue(event.target.value);
              setActive(-1);
              if (!open) show();
            }}
            onFocus={show}
            onClick={() => {
              if (!open) show();
            }}
            onKeyDown={onKeyDown}
            placeholder="Buscá un perfume, un aroma, un reloj…"
          />
          <button aria-label="Buscar productos" type="submit">
            <ChevronRight size={20} aria-hidden="true" />
          </button>
        </form>
        <button type="button" className="text-link search-cancel" onClick={leave}>
          Cancelar
        </button>
        {/* Sin `preventDefault` en mousedown, tocar un resultado desenfoca el campo y lo cierra antes. */}
        <div
          className="search-panel"
          hidden={!open}
          onMouseDown={(event) => event.preventDefault()}
        >
          <p className={status ? "search-status" : "sr-only"} role="status">
            {status}
            {open && !status && query && (
              <span className="sr-only">
                {found.length === 1 ? "1 resultado" : `${found.length} resultados`}
              </span>
            )}
          </p>
          <SearchResults
            listId={listId}
            groups={open ? groups : []}
            active={active}
            onChoose={(event) => {
              if (!isModified(event)) leave();
            }}
          />
        </div>
      </div>
    </div>
  );
}

/** Con `?q=` en la URL el campo arranca con ese texto (y se actualiza al navegar). */
function SearchFromUrl() {
  const q = useSearchParams().get("q")?.trim() ?? "";
  return <SearchForm key={q} initial={q} />;
}

/** `useSearchParams` exige un Suspense en el export estático: el fallback es el campo vacío. */
export function HeaderSearch() {
  return (
    <Suspense fallback={<SearchForm initial="" />}>
      <SearchFromUrl />
    </Suspense>
  );
}
